const crypto = require("crypto");
const mongoose = require("mongoose");
const Wallet = require("../models/Wallet");
const Transaction = require("../models/Transaction");

function makeRequestHash(from, to, amount) {
  return crypto
    .createHash("sha256")
    .update(`${String(from)}:${String(to)}:${amount}`)
    .digest("hex");
}

async function transferMoney(req, res) {
  const { toUserId, amount } = req.body;
  const fromUserId = req.user.id;
  const idempotencyKey = req.get("Idempotency-Key");

  if (!idempotencyKey || idempotencyKey.length > 200) {
    return res.status(400).json({
      success: false,
      message: "A valid Idempotency-Key header is required"
    });
  }

  if (
    !mongoose.isValidObjectId(fromUserId) ||
    !mongoose.isValidObjectId(toUserId) ||
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Valid toUserId and positive numeric amount are required"
    });
  }

  if (String(fromUserId) === String(toUserId)) {
    return res.status(400).json({
      success: false,
      message: "You cannot transfer money to yourself"
    });
  }

  const requestHash = makeRequestHash(fromUserId, toUserId, amount);

  // Fast path for retries. The unique index below is still required
  // to protect against simultaneous requests using the same key.
  const existing = await Transaction.findOne({ idempotencyKey }).lean();
  if (existing) {
    if (existing.requestHash !== requestHash) {
      return res.status(409).json({
        success: false,
        message: "Idempotency-Key was already used with different request data"
      });
    }
    return res.status(existing.status === "success" ? 200 : 400).json({
      success: existing.status === "success",
      message: "Returning the original result",
      data: existing
    });
  }

  const session = await mongoose.startSession();

  try {
    let transactionResult;

    await session.withTransaction(async () => {
      const previous = await Transaction.findOne({ idempotencyKey })
        .session(session);

      if (previous) {
        if (previous.requestHash !== requestHash) {
          const error = new Error("IDEMPOTENCY_KEY_REUSED");
          error.statusCode = 409;
          throw error;
        }
        transactionResult = previous;
        return;
      }

      const receiverWallet = await Wallet.findOne({ userId: toUserId })
        .session(session);

      if (!receiverWallet) {
        const error = new Error("Receiver wallet not found");
        error.statusCode = 404;
        throw error;
      }

      // Conditional atomic debit prevents the balance from going below zero.
      const senderWallet = await Wallet.findOneAndUpdate(
        { userId: fromUserId, balance: { $gte: amount } },
        { $inc: { balance: -amount } },
        { new: true, session, runValidators: true }
      );

      if (!senderWallet) {
        const [failed] = await Transaction.create(
          [{
            from: fromUserId,
            to: toUserId,
            amount,
            status: "failed",
            idempotencyKey,
            requestHash
          }],
          { session }
        );
        transactionResult = failed;
        return;
      }

      const creditedWallet = await Wallet.findOneAndUpdate(
        { userId: toUserId },
        { $inc: { balance: amount } },
        { new: true, session, runValidators: true }
      );

      if (!creditedWallet) {
        throw new Error("Receiver wallet could not be credited");
      }

      const [successful] = await Transaction.create(
        [{
          from: fromUserId,
          to: toUserId,
          amount,
          status: "success",
          idempotencyKey,
          requestHash
        }],
        { session }
      );

      transactionResult = successful;
    });

    const isSuccess = transactionResult.status === "success";
    return res.status(isSuccess ? 200 : 400).json({
      success: isSuccess,
      message: isSuccess ? "Transfer successful" : "Insufficient balance",
      data: transactionResult
    });
  } catch (error) {
    // Concurrent requests with the same key may race on the unique index.
    if (error.code === 11000 || error.statusCode === 409) {
      const previous = await Transaction.findOne({ idempotencyKey }).lean();

      if (previous) {
        if (previous.requestHash !== requestHash) {
          return res.status(409).json({
            success: false,
            message: "Idempotency-Key was already used with different request data"
          });
        }
        return res.status(previous.status === "success" ? 200 : 400).json({
          success: previous.status === "success",
          message: "Returning the original result",
          data: previous
        });
      }
    }

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
    }

    console.error("Transfer error:", error);
    return res.status(500).json({
      success: false,
      message: "Transfer could not be completed"
    });
  } finally {
    await session.endSession();
  }
}

module.exports = { transferMoney };
