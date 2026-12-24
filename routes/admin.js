// Routes that only the admin can use
const express = require("express");
// database models
const User = require("../models/User");
const Doctor = require("../models/Doctor");
const Appointment = require("../models/Appointment");
// our helpers
const { verifyToken, verifyAdmin } = require("../middleware/auth");
const { cleanText } = require("../helpers/validate");

const router = express.Router();

// protect every route in this file: logged in AND admin
router.use(verifyToken, verifyAdmin);

// GET /api/admin/stats - totals for the admin dashboard
router.get("/stats", async function (req, res) {
  const users = await User.countDocuments();
  const doctors = await Doctor.countDocuments();
  const appointments = await Appointment.find();

  const byStatus = { Pending: 0, Paid: 0, Approved: 0, Completed: 0, Cancelled: 0 };
  let money = 0;

  // count one appointment at a time
  for (const appointment of appointments) {
    byStatus[appointment.status] = byStatus[appointment.status] + 1;
    if (appointment.paymentStatus === "Paid") {
      money = money + appointment.amount;
    }
  }

  res.json({ users: users, doctors: doctors, total: appointments.length, byStatus: byStatus, money: money });
});

// GET /api/admin/users - all users, 10 per page
router.get("/users", async function (req, res) {
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const limit = 10;

  // "-passwordHash" means: do not send this field
  const users = await User.find()
    .select("-passwordHash")
    .sort({ createdAt: -1, _id: 1 })
    .skip((page - 1) * limit)
    .limit(limit);
  const total = await User.countDocuments();

  res.json({ users: users, page: page, totalPages: Math.ceil(total / limit) });
});

// find the user to change. Sends the error itself and returns null if not allowed
async function findOtherUser(req, res) {
  // the admin must not lock themselves out
  if (req.params.id === String(req.user._id)) {
    res.status(400).json({ message: "You cannot change your own account" });
    return null;
  }
  const user = await User.findById(req.params.id);
  if (!user) {
    res.status(404).json({ message: "User not found" });
    return null;
  }
  return user;
}

// PATCH /api/admin/users/:id/role - change a user's role
router.patch("/users/:id/role", async function (req, res) {
  const role = cleanText((req.body || {}).role);
  if (["patient", "doctor", "admin"].includes(role) === false) {
    return res.status(400).json({ message: "Invalid role" });
  }

  const user = await findOtherUser(req, res);
  if (!user) {
    return;
  }

  // open appointments would be left with nobody to manage them
  const doctor = await Doctor.findOne({ userId: user._id });
  const open = { $in: ["Pending", "Paid", "Approved"] };
  let busy = await Appointment.exists({ patientId: user._id, status: open });
  if (!busy && doctor) {
    busy = await Appointment.exists({ doctorId: doctor._id, status: open });
  }
  if (busy) {
    return res.status(400).json({ message: "This user has open appointments, finish or cancel them first" });
  }

  user.role = role;
  await user.save();

  // the profile is shown only while the user is an active doctor
  if (doctor) {
    doctor.isVisible = role === "doctor" && user.isBlocked === false;
    await doctor.save();
  }

  res.json({ message: "Role updated" });
});

// PATCH /api/admin/users/:id/block - block or unblock a user
router.patch("/users/:id/block", async function (req, res) {
  const isBlocked = (req.body || {}).isBlocked === true;

  const user = await findOtherUser(req, res);
  if (!user) {
    return;
  }

  user.isBlocked = isBlocked;
  await user.save();

  // hide a blocked doctor from the public list
  await Doctor.updateOne({ userId: user._id }, { isVisible: isBlocked === false && user.role === "doctor" });

  res.json({ message: isBlocked ? "User blocked" : "User unblocked" });
});

// GET /api/admin/payments - every payment in the system
router.get("/payments", async function (req, res) {
  // $ne "Unpaid" means Paid or Refunded
  const payments = await Appointment.find({ paymentStatus: { $ne: "Unpaid" } })
    .populate("patientId", "name email")
    .populate("doctorId", "name")
    .sort({ paidAt: -1 });
  res.json({ payments: payments });
});

module.exports = router;
