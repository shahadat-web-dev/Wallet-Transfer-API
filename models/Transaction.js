const mongoose = require("mongoose");

const transactionSchema = new mongoose.Schema(
  {
    from: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    to: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01
    },
    status: {
      type: String,
      enum: ["success", "failed"],
      required: true
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true
    },
    requestHash: {
      type: String,
      required: true
    }
  },
  { timestamps: true }
);

transactionSchema.index({ idempotencyKey: 1 }, { unique: true });

module.exports = mongoose.model("Transaction", transactionSchema);
