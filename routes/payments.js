// Routes for paying through the mock (pretend) gateway
const express = require("express");
// database model
const Appointment = require("../models/Appointment");
// our helpers
const { verifyToken, verifyPatient } = require("../middleware/auth");
const { cleanText, isPast } = require("../helpers/validate");
const gateway = require("../helpers/mockGateway");
const { markAsPaid, refundMoney } = require("../helpers/payment");

const router = express.Router();

// every payment route needs a logged in patient
router.use(verifyToken, verifyPatient);

// find this patient's appointment that belongs to a checkout page
async function findBySession(sessionId, patientId) {
  // an empty id would match every unpaid appointment, so reject it
  if (!sessionId) {
    return null;
  }
  return await Appointment.findOne({ paymentSessionId: sessionId, patientId: patientId });
}

// POST /api/payments/checkout - get the address of the payment page
router.post("/checkout", async function (req, res) {
  const body = req.body || {};

  // the appointment must belong to this patient
  const appointment = await Appointment.findOne({
    _id: cleanText(body.appointmentId),
    patientId: req.user._id,
  });

  if (!appointment) {
    return res.status(404).json({ message: "Appointment not found" });
  }
  if (appointment.status !== "Pending") {
    return res.status(400).json({ message: "This appointment does not need payment" });
  }
  if (isPast(appointment.date, appointment.time)) {
    return res.status(400).json({ message: "The appointment time has passed" });
  }

  // was a payment page already made? then never charge twice
  let session = await gateway.findSession(appointment.paymentSessionId);
  if (session && session.status === "paid") {
    markAsPaid(appointment, session);
    await appointment.save();
    return res.json({ url: "", message: "Already paid" });
  }

  // make a new page only when there is no open one
  if (!session || session.status !== "open") {
    // the price comes from our database, never from the browser
    session = await gateway.createSession(appointment.amount);
    appointment.paymentSessionId = session.sessionId;
    await appointment.save();
  }

  const website = process.env.CLIENT_URL || "http://localhost:3000";
  res.json({ url: website + "/patient/checkout?session_id=" + session.sessionId });
});

// GET /api/payments/session/:sessionId - details shown on the payment page
router.get("/session/:sessionId", async function (req, res) {
  const appointment = await findBySession(req.params.sessionId, req.user._id);
  if (!appointment) {
    return res.status(404).json({ message: "Payment not found" });
  }
  // add the doctor's name
  await appointment.populate("doctorId", "name");

  res.json({
    doctorName: appointment.doctorId ? appointment.doctorId.name : "",
    date: appointment.date,
    time: appointment.time,
    amount: appointment.amount,
    status: appointment.status,
  });
});

// POST /api/payments/pay - the mock gateway takes the card
router.post("/pay", async function (req, res) {
  const body = req.body || {};
  const sessionId = cleanText(body.sessionId);

  // only the owner can pay, and only the newest payment page
  const appointment = await findBySession(sessionId, req.user._id);
  if (!appointment || appointment.status !== "Pending") {
    return res.status(400).json({ message: "This payment page is closed" });
  }
  if (isPast(appointment.date, appointment.time)) {
    return res.status(400).json({ message: "The appointment time has passed" });
  }

  const problem = await gateway.chargeCard(
    sessionId,
    cleanText(body.cardNumber),
    cleanText(body.expiry),
    cleanText(body.cvc)
  );
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  // the appointment is NOT changed here, /confirm verifies first
  res.json({ message: "Payment received" });
});

// POST /api/payments/confirm - VERIFY the payment on the server
router.post("/confirm", async function (req, res) {
  const body = req.body || {};
  const sessionId = cleanText(body.sessionId);

  const appointment = await findBySession(sessionId, req.user._id);
  if (!appointment) {
    return res.status(404).json({ message: "Payment not found" });
  }

  // already saved before (for example the page was reloaded)
  if (appointment.paymentStatus !== "Unpaid") {
    return res.json({ appointment: appointment });
  }

  // never trust the browser: ask the gateway if the money was paid
  const session = await gateway.findSession(sessionId);
  if (!session || session.status !== "paid") {
    return res.status(400).json({ message: "Payment is not completed" });
  }

  markAsPaid(appointment, session);
  // if the booking was cancelled in the meantime, give the money back
  if (appointment.status === "Cancelled") {
    await refundMoney(appointment);
  }
  await appointment.save();
  res.json({ appointment: appointment });
});

module.exports = router;
