// A pretend payment gateway. No real money moves and card numbers are never saved.

// crypto makes random ids that cannot be guessed
const crypto = require("crypto");
// the gateway's own records
const MockPayment = require("../models/MockPayment");

// test card that always works
const GOOD_CARD = "4242424242424242";
// test card that is always declined
const DECLINED_CARD = "4000000000000002";

// make a new checkout session and return it
async function createSession(amount) {
  const sessionId = "mock_" + crypto.randomBytes(16).toString("hex");
  return await MockPayment.create({ sessionId: sessionId, amount: amount });
}

// read one session (null if it does not exist)
async function findSession(sessionId) {
  if (!sessionId) {
    return null;
  }
  return await MockPayment.findOne({ sessionId: sessionId });
}

// close a checkout page so it cannot be paid any more
async function expireSession(sessionId) {
  // only an "open" session changes, a paid one stays paid
  await MockPayment.updateOne({ sessionId: sessionId, status: "open" }, { status: "expired" });
}

// try to take the money. Returns an error message, or "" when it worked
async function chargeCard(sessionId, cardNumber, expiry, cvc) {
  // remove spaces from "4242 4242 4242 4242"
  const card = cardNumber.replace(/ /g, "");

  // expiry looks like "12/30" (month/year)
  if (/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry) === false) {
    return "Expiry must look like 12/30";
  }
  const month = Number(expiry.slice(0, 2));
  const year = 2000 + Number(expiry.slice(3));
  // day 1 of the next month = the moment the card stops working
  if (new Date(year, month, 1) <= new Date()) {
    return "This card has expired";
  }
  if (/^\d{3}$/.test(cvc) === false) {
    return "CVC must be 3 numbers";
  }
  if (card === DECLINED_CARD) {
    return "Your card was declined";
  }
  if (card !== GOOD_CARD) {
    return "Please use the test card 4242 4242 4242 4242";
  }

  // change "open" to "paid" in one step, so a double click cannot pay twice
  const paid = await MockPayment.findOneAndUpdate(
    { sessionId: sessionId, status: "open" },
    { status: "paid", transactionId: "txn_" + crypto.randomBytes(8).toString("hex") },
    { returnDocument: "after" }
  );
  if (!paid) {
    return "This payment page is closed";
  }
  return "";
}

// give the money back
async function refund(transactionId) {
  await MockPayment.updateOne({ transactionId: transactionId, status: "paid" }, { status: "refunded" });
}

// share the functions with other files
module.exports = { createSession, findSession, expireSession, chargeCard, refund };
