// Routes for paying with Stripe (sandbox / test mode)
const express = require("express");
// database model
const Appointment = require("../models/Appointment");
// our helpers
const { verifyToken, verifyPatient } = require("../middleware/auth");
const { cleanText, isPast } = require("../helpers/validate");
const { getStripe, getSession, markAsPaid, refundMoney } = require("../helpers/payment");

const router = express.Router();

// every payment route needs a logged in patient
router.use(verifyToken, verifyPatient);

// POST /api/payments/checkout - get the address of the Stripe payment page
router.post("/checkout", async function (req, res) {
  const body = req.body || {};

  // the appointment must belong to this patient
  const appointment = await Appointment.findOne({
    _id: cleanText(body.appointmentId),
    patientId: req.user._id,
  }).populate("doctorId", "name");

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
  const oldSession = await getSession(appointment);
  if (oldSession && oldSession.payment_status === "paid") {
    markAsPaid(appointment, oldSession);
    await appointment.save();
    return res.json({ url: "", message: "Already paid" });
  }
  if (oldSession && oldSession.status === "open") {
    return res.json({ url: oldSession.url });
  }

  const website = process.env.CLIENT_URL || "http://localhost:3000";

  // create a new Stripe checkout page
  const session = await getStripe().checkout.sessions.create(
    {
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            // Stripe counts in cents, so multiply by 100
            unit_amount: Math.round(appointment.amount * 100),
            product_data: {
              name: "Appointment with " + appointment.doctorId.name,
              description: appointment.date + " at " + appointment.time,
            },
          },
        },
      ],
      // Stripe sends the patient back to these pages
      success_url: website + "/patient/payment-success?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: website + "/patient/appointments",
    },
    // if the button is clicked twice, Stripe returns the same page instead of two
    {
      idempotencyKey:
        "pay-" + appointment._id + "-" + appointment.date + "-" + appointment.time + "-" + appointment.stripeSessionId,
    }
  );

  // remember the page so we can check it later
  appointment.stripeSessionId = session.id;
  await appointment.save();
  res.json({ url: session.url });
});

// POST /api/payments/confirm - VERIFY the payment on the server
router.post("/confirm", async function (req, res) {
  const body = req.body || {};
  const sessionId = cleanText(body.sessionId);

  // empty id would match every unpaid appointment, so reject it
  if (!sessionId) {
    return res.status(400).json({ message: "Missing payment id" });
  }

  const appointment = await Appointment.findOne({ stripeSessionId: sessionId, patientId: req.user._id });
  if (!appointment) {
    return res.status(404).json({ message: "Payment not found" });
  }

  // already saved before (for example the page was reloaded)
  if (appointment.paymentStatus !== "Unpaid") {
    return res.json({ appointment: appointment });
  }

  // never trust the browser: ask Stripe directly if the money was paid
  const session = await getSession(appointment);
  if (session.payment_status !== "paid") {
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
