// mongoose helps us talk to MongoDB
const mongoose = require("mongoose");

// One booking made by a patient with a doctor
const appointmentSchema = new mongoose.Schema(
  {
    // who booked it
    patientId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // which doctor profile was booked
    doctorId: { type: mongoose.Schema.Types.ObjectId, ref: "Doctor", required: true },
    // date as text, for example "2026-12-31"
    date: { type: String, required: true },
    // time as text, for example "10:00"
    time: { type: String, required: true },
    // why the patient wants to see the doctor
    reason: { type: String, required: true },
    // where the booking is in its life
    status: {
      type: String,
      enum: ["Pending", "Paid", "Approved", "Completed", "Cancelled"],
      default: "Pending",
    },
    // money status
    paymentStatus: { type: String, enum: ["Unpaid", "Paid", "Refunded"], default: "Unpaid" },
    // fee copied at booking time, so a later fee change does not affect old bookings
    amount: { type: Number, required: true },
    // true while this booking holds the time slot, false after it is cancelled
    holdsSlot: { type: Boolean, default: true },
    // id of the Stripe checkout page
    stripeSessionId: { type: String, default: "" },
    // id of the Stripe payment (needed for refunds)
    transactionId: { type: String, default: "" },
    // when the money was received
    paidAt: { type: Date },
  },
  // adds "createdAt" and "updatedAt" automatically
  { timestamps: true }
);

// BUSINESS RULE: no double booking.
// The database itself refuses two active bookings for the same doctor, date and time.
// This also works when two patients click "Book" at exactly the same moment.
appointmentSchema.index(
  { doctorId: 1, date: 1, time: 1 },
  { unique: true, partialFilterExpression: { holdsSlot: true } }
);

// create the "appointments" collection and share it with other files
module.exports = mongoose.model("Appointment", appointmentSchema);
