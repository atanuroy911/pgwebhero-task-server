// What OUR app does with payments (the gateway itself is in mockGateway.js)
const gateway = require("./mockGateway");

// save the payment on the appointment after the gateway says it is paid
function markAsPaid(appointment, session) {
  // only a waiting booking moves to "Paid"
  if (appointment.status === "Pending") {
    appointment.status = "Paid";
  }
  appointment.paymentStatus = "Paid";
  // keep the receipt number for refunds
  appointment.transactionId = session.transactionId;
  appointment.paidAt = new Date();
}

// give the money back to the patient
async function refundMoney(appointment) {
  await gateway.refund(appointment.transactionId);
  appointment.paymentStatus = "Refunded";
}

// cancel a booking: close or refund the payment, then free the time slot
async function cancelAppointment(appointment) {
  // maybe the patient paid but our app was not told yet
  if (appointment.paymentStatus === "Unpaid" && appointment.paymentSessionId) {
    // close the page first, then look: nobody can pay in between
    await gateway.expireSession(appointment.paymentSessionId);
    const session = await gateway.findSession(appointment.paymentSessionId);

    if (session && session.status === "paid") {
      // money was taken, record it so it gets refunded below
      markAsPaid(appointment, session);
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
module.exports = { markAsPaid, refundMoney, cancelAppointment };
