const express = require("express");
const verifyToken = require("../middleware/auth");
const { transferMoney } = require("../controllers/wallet.controller");

const router = express.Router();

router.post("/transfer", verifyToken, transferMoney);

module.exports = router;
