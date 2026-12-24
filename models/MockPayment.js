// mongoose helps us talk to MongoDB
const mongoose = require("mongoose");

// The MOCK GATEWAY's own record of one payment.
// A real gateway (Stripe, SSLCommerz) keeps this on its own servers.
const mockPaymentSchema = new mongoose.Schema(
  {
    // id of the checkout page
    sessionId: { type: String, required: true, unique: true },
    // how much to pay
    amount: { type: Number, required: true },
    // open = waiting, paid = money received, expired = closed, refunded = money returned
    status: { type: String, enum: ["open", "paid", "expired", "refunded"], default: "open" },
    // receipt number, filled after paying
    transactionId: { type: String, default: "" },
  },
  // adds "createdAt" and "updatedAt" automatically
  { timestamps: true }
);

// create the "mockpayments" collection and share it with other files
module.exports = mongoose.model("MockPayment", mockPaymentSchema);
