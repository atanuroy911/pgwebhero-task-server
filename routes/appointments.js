// Routes for booking and managing appointments
const express = require("express");
// database models
const Appointment = require("../models/Appointment");
const Doctor = require("../models/Doctor");
// our helpers
const { verifyToken, verifyPatient, verifyDoctor } = require("../middleware/auth");
const { cleanText, isDate, isTime, isPast, getTodayText } = require("../helpers/validate");
const gateway = require("../helpers/mockGateway");
const { markAsPaid, cancelAppointment } = require("../helpers/payment");

const router = express.Router();

// every route in this file needs a logged in user
router.use(verifyToken);

// check date, time and reason. Returns an error message, or "" if all is fine
function checkBooking(doctor, date, time, reason) {
  if (isDate(date) === false) {
    return "Please choose a valid date";
  }
  if (isTime(time) === false || doctor.slots.includes(time) === false) {
    return "Please choose one of the doctor's time slots";
  }
  if (isPast(date, time)) {
    return "You cannot book a time in the past";
  }
  if (reason.length < 3 || reason.length > 300) {
    return "Reason must be 3 to 300 characters";
  }
  return "";
}

// find an appointment only if it belongs to this patient (ownership check)
async function findPatientAppointment(req) {
  return await Appointment.findOne({ _id: req.params.id, patientId: req.user._id });
}

// find an appointment only if it belongs to this doctor (ownership check)
async function findDoctorAppointment(req) {
  const doctor = await Doctor.findOne({ userId: req.user._id });
  if (!doctor) {
    return null;
  }
  return await Appointment.findOne({ _id: req.params.id, doctorId: doctor._id });
}

// POST /api/appointments - book a time slot (patient)
router.post("/", verifyPatient, async function (req, res) {
  const body = req.body || {};
  const date = cleanText(body.date);
  const time = cleanText(body.time);
  const reason = cleanText(body.reason);

  const doctor = await Doctor.findOne({ _id: cleanText(body.doctorId), isVisible: true });
  if (!doctor) {
    return res.status(404).json({ message: "Doctor not found" });
  }

  const problem = checkBooking(doctor, date, time, reason);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  // BUSINESS RULE: no double booking
  const taken = await Appointment.exists({ doctorId: doctor._id, date: date, time: time, holdsSlot: true });
  if (taken) {
    return res.status(409).json({ message: "This time slot is already booked" });
  }

  // the price comes from the database, never from the browser
  const appointment = await Appointment.create({
    patientId: req.user._id,
    doctorId: doctor._id,
    date: date,
    time: time,
    reason: reason,
    amount: doctor.fee,
  });
  res.status(201).json({ appointment: appointment });
});

// GET /api/appointments/mine - booking history of the patient
router.get("/mine", verifyPatient, async function (req, res) {
  // "populate" replaces doctorId with the doctor's name and specialty
  const appointments = await Appointment.find({ patientId: req.user._id })
    .populate("doctorId", "name specialty slots")
    .sort({ date: -1, time: -1 });
  res.json({ appointments: appointments });
});

// GET /api/appointments/doctor - bookings made with the logged in doctor
router.get("/doctor", verifyDoctor, async function (req, res) {
  const doctor = await Doctor.findOne({ userId: req.user._id });
  if (!doctor) {
    return res.json({ appointments: [] });
  }

  const appointments = await Appointment.find({ doctorId: doctor._id })
    .populate("patientId", "name email")
    .sort({ date: -1, time: -1 });
  res.json({ appointments: appointments });
});

// GET /api/appointments/stats - numbers for the patient and doctor dashboards
router.get("/stats", async function (req, res) {
  // which appointments belong to this user?
  let filter = { patientId: req.user._id };

  if (req.user.role === "doctor") {
    const doctor = await Doctor.findOne({ userId: req.user._id });
    // without a profile nothing can match
    filter = { doctorId: doctor ? doctor._id : null };
  }

  const appointments = await Appointment.find(filter);

  // start every counter at zero
  const byStatus = { Pending: 0, Paid: 0, Approved: 0, Completed: 0, Cancelled: 0 };
  let money = 0;

  // count one appointment at a time
  for (const appointment of appointments) {
    byStatus[appointment.status] = byStatus[appointment.status] + 1;
    // add only money that was paid and not refunded
    if (appointment.paymentStatus === "Paid") {
      money = money + appointment.amount;
    }
  }

  res.json({ total: appointments.length, byStatus: byStatus, money: money });
});

// PUT /api/appointments/:id - patient changes date, time or reason before paying
router.put("/:id", verifyPatient, async function (req, res) {
  const appointment = await findPatientAppointment(req);
  if (!appointment) {
    return res.status(404).json({ message: "Appointment not found" });
  }
  if (appointment.status !== "Pending") {
    return res.status(400).json({ message: "Only pending appointments can be changed" });
  }

  const body = req.body || {};
  const date = cleanText(body.date);
  const time = cleanText(body.time);
  const reason = cleanText(body.reason);

  const doctor = await Doctor.findOne({ _id: appointment.doctorId, isVisible: true });
  if (!doctor) {
    return res.status(404).json({ message: "Doctor is not available" });
  }

  const problem = checkBooking(doctor, date, time, reason);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  // is the new time used by a different appointment? ($ne means "not equal")
  const taken = await Appointment.exists({
    _id: { $ne: appointment._id },
    doctorId: doctor._id,
    date: date,
    time: time,
    holdsSlot: true,
  });
  if (taken) {
    return res.status(409).json({ message: "This time slot is already booked" });
  }

  // an old checkout page is for the old time, so close it, then check it
  await gateway.expireSession(appointment.paymentSessionId);
  const session = await gateway.findSession(appointment.paymentSessionId);
  if (session && session.status === "paid") {
    markAsPaid(appointment, session);
    await appointment.save();
    return res.status(400).json({ message: "This appointment is already paid, it cannot be changed" });
  }
  appointment.date = date;
  appointment.time = time;
  appointment.reason = reason;
  appointment.paymentSessionId = "";
  await appointment.save();
  res.json({ appointment: appointment });
});

// DELETE /api/appointments/:id - patient removes an unpaid booking
router.delete("/:id", verifyPatient, async function (req, res) {
  const appointment = await findPatientAppointment(req);
  if (!appointment) {
    return res.status(404).json({ message: "Appointment not found" });
  }
  // paid and refunded records are kept as payment history
  const canDelete = appointment.status === "Pending" || appointment.status === "Cancelled";
  if (canDelete === false || appointment.paymentStatus !== "Unpaid") {
    return res.status(400).json({ message: "Only unpaid appointments can be deleted" });
  }

  // close the checkout page first (also refunds if money arrived meanwhile)
  if (appointment.status === "Pending") {
    await cancelAppointment(appointment);
  }
  if (appointment.paymentStatus !== "Unpaid") {
    return res.json({ message: "It was already paid, so it was cancelled and refunded" });
  }

  await appointment.deleteOne();
  res.json({ message: "Appointment deleted" });
});

// PATCH /api/appointments/:id/cancel - patient cancels, or doctor declines
router.patch("/:id/cancel", async function (req, res) {
  // pick the ownership check that matches the role
  let appointment = null;
  if (req.user.role === "patient") {
    appointment = await findPatientAppointment(req);
  } else if (req.user.role === "doctor") {
    appointment = await findDoctorAppointment(req);
  }

  if (!appointment) {
    return res.status(404).json({ message: "Appointment not found" });
  }
  if (appointment.status === "Completed" || appointment.status === "Cancelled") {
    return res.status(400).json({ message: "This appointment cannot be cancelled" });
  }
  // a patient cannot take the money back after the visit time
  const paid = appointment.paymentStatus === "Paid";
  if (req.user.role === "patient" && paid && isPast(appointment.date, appointment.time)) {
    return res.status(400).json({ message: "The appointment time has passed, it cannot be cancelled" });
  }

  await cancelAppointment(appointment);
  res.json({ appointment: appointment });
});

// PATCH /api/appointments/:id/approve - doctor confirms a paid booking
router.patch("/:id/approve", verifyDoctor, async function (req, res) {
  const appointment = await findDoctorAppointment(req);
  if (!appointment) {
    return res.status(404).json({ message: "Appointment not found" });
  }
  // BUSINESS RULE: only paid bookings can be approved
  if (appointment.status !== "Paid") {
    return res.status(400).json({ message: "Only paid appointments can be approved" });
  }

  appointment.status = "Approved";
  await appointment.save();
  res.json({ appointment: appointment });
});

// PATCH /api/appointments/:id/complete - doctor marks the visit as done
router.patch("/:id/complete", verifyDoctor, async function (req, res) {
  const appointment = await findDoctorAppointment(req);
  if (!appointment) {
    return res.status(404).json({ message: "Appointment not found" });
  }
  if (appointment.status !== "Approved") {
    return res.status(400).json({ message: "Only approved appointments can be completed" });
  }
  // a visit in a future day cannot be finished yet
  if (appointment.date > getTodayText()) {
    return res.status(400).json({ message: "You can complete it on the appointment day" });
  }

  appointment.status = "Completed";
  await appointment.save();
  res.json({ appointment: appointment });
});

module.exports = router;
