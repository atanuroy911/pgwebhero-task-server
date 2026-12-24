// All Stripe (payment gateway) work is kept in this file
const Stripe = require("stripe");

// returns a Stripe object made with our secret key
function getStripe() {
  // give a clear message if the key is missing
  if (!process.env.STRIPE_SECRET_KEY) {
    const error = new Error("Payment is not set up: add STRIPE_SECRET_KEY on the server");
    error.status = 500;
    throw error;
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

// ask Stripe about the appointment's checkout page (returns null if none was made)
async function getSession(appointment) {
  if (!appointment.stripeSessionId) {
    return null;
  }
  return await getStripe().checkout.sessions.retrieve(appointment.stripeSessionId);
}

// save the payment on the appointment after Stripe says it is paid
function markAsPaid(appointment, session) {
  // only a waiting booking moves to "Paid"
  if (appointment.status === "Pending") {
    appointment.status = "Paid";
  }
  appointment.paymentStatus = "Paid";
  // keep the Stripe payment id for refunds
  appointment.transactionId = String(session.payment_intent);
  appointment.paidAt = new Date();
}

// give the money back to the patient
async function refundMoney(appointment) {
  await getStripe().refunds.create(
    { payment_intent: appointment.transactionId },
    // the same key stops Stripe from refunding twice
    { idempotencyKey: "refund-" + appointment._id }
  );
  appointment.paymentStatus = "Refunded";
}

// cancel a booking: close or refund the payment, then free the time slot
async function cancelAppointment(appointment) {
  // maybe the patient paid but our database was not told yet, so ask Stripe
  if (appointment.paymentStatus === "Unpaid") {
    const session = await getSession(appointment);

    if (session && session.payment_status === "paid") {
      // money was taken, record it so it gets refunded below
      markAsPaid(appointment, session);
    } else if (session && session.status === "open") {
      // close the checkout page so nobody can pay for a cancelled booking
      await getStripe().checkout.sessions.expire(session.id);
    }
  }

  // refund if money was received
  if (appointment.paymentStatus === "Paid") {
    await refundMoney(appointment);
  }

  appointment.status = "Cancelled";
  // the time slot becomes free again
  appointment.holdsSlot = false;
  await appointment.save();
}

// share the functions with the route files
module.exports = { getStripe, getSession, markAsPaid, refundMoney, cancelAppointment };
