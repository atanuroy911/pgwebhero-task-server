// Routes for doctor profiles: public list and details, plus CRUD for the doctor
const express = require("express");
// database models
const Doctor = require("../models/Doctor");
const Appointment = require("../models/Appointment");
// our helpers
const { verifyToken, verifyDoctor } = require("../middleware/auth");
const { cleanText, isDate, isTime } = require("../helpers/validate");

const router = express.Router();

// check the profile form, returns { error } or { data }
function checkProfile(body) {
  const name = cleanText(body.name);
  const specialty = cleanText(body.specialty);
  const about = cleanText(body.about);
  // turn the input into numbers
  const fee = Number(body.fee);
  const experience = Number(body.experience);

  if (name.length < 2 || name.length > 60) {
    return { error: "Name must be 2 to 60 letters" };
  }
  if (specialty.length < 2 || specialty.length > 40) {
    return { error: "Specialty must be 2 to 40 letters" };
  }
  if (!(fee >= 1 && fee <= 10000)) {
    return { error: "Fee must be between 1 and 10000" };
  }
  if (!(experience >= 0 && experience <= 60)) {
    return { error: "Experience must be between 0 and 60 years" };
  }
  if (about.length > 500) {
    return { error: "About must be 500 characters or less" };
  }
  if (!Array.isArray(body.slots) || body.slots.length === 0) {
    return { error: "Add at least one time slot" };
  }

  // keep only good and unique times
  const slots = [];
  for (const slot of body.slots) {
    if (typeof slot !== "string" || isTime(slot) === false) {
      return { error: "Time slots must look like 09:00" };
    }
    if (slots.includes(slot) === false) {
      slots.push(slot);
    }
  }
  // show the times from morning to night
  slots.sort();

  return {
    data: {
      name: name,
      specialty: specialty,
      fee: fee,
      experience: experience,
      about: about,
      slots: slots,
    },
  };
}

// GET /api/doctors - public list with search, filter, sort and pagination
router.get("/", async function (req, res) {
  // values from the address, like ?search=ali&page=2
  const search = cleanText(req.query.search);
  const specialty = cleanText(req.query.specialty);
  const sort = cleanText(req.query.sort);
  // page must be 1 or more
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  // how many doctors per page
  const limit = 6;

  // only show visible doctors
  const filter = { isVisible: true };

  if (search) {
    // put "\" before special characters so they are searched as normal text
    const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // "i" means capital and small letters are the same
    filter.name = { $regex: safeSearch, $options: "i" };
  }
  if (specialty) {
    filter.specialty = specialty;
  }

  // newest first unless the user chooses something else (1 = up, -1 = down)
  let sortBy = { createdAt: -1 };
  if (sort === "fee_low") {
    sortBy = { fee: 1 };
  } else if (sort === "fee_high") {
    sortBy = { fee: -1 };
  } else if (sort === "experience") {
    sortBy = { experience: -1 };
  }
  // "_id" keeps the order the same when two values are equal
  sortBy._id = 1;

  // skip the earlier pages and take only one page
  const doctors = await Doctor.find(filter)
    .sort(sortBy)
    .skip((page - 1) * limit)
    .limit(limit);
  // count all matches to know how many pages there are
  const total = await Doctor.countDocuments(filter);

  res.json({ doctors: doctors, total: total, page: page, totalPages: Math.ceil(total / limit) });
});

// GET /api/doctors/specialties - list for the filter dropdown
router.get("/specialties", async function (req, res) {
  // "distinct" gives every different value once
  const specialties = await Doctor.distinct("specialty", { isVisible: true });
  res.json({ specialties: specialties });
});

// GET /api/doctors/mine - the logged in doctor's own profile
router.get("/mine", verifyToken, verifyDoctor, async function (req, res) {
  // search by the user id from the token, so nobody can read another one here
  const doctor = await Doctor.findOne({ userId: req.user._id });
  res.json({ doctor: doctor });
});

// POST /api/doctors/mine - create my profile
router.post("/mine", verifyToken, verifyDoctor, async function (req, res) {
  const result = checkProfile(req.body || {});
  if (result.error) {
    return res.status(400).json({ message: result.error });
  }

  // the owner is always the logged in user
  result.data.userId = req.user._id;
  // the database allows only one profile per user
  const doctor = await Doctor.create(result.data);
  res.status(201).json({ doctor: doctor });
});

// PUT /api/doctors/mine - update my profile
router.put("/mine", verifyToken, verifyDoctor, async function (req, res) {
  const result = checkProfile(req.body || {});
  if (result.error) {
    return res.status(400).json({ message: result.error });
  }

  // returnDocument "after" gives back the profile after the change
  const doctor = await Doctor.findOneAndUpdate({ userId: req.user._id }, result.data, { returnDocument: "after" });
  if (!doctor) {
    return res.status(404).json({ message: "Create your profile first" });
  }
  res.json({ doctor: doctor });
});

// DELETE /api/doctors/mine - delete my profile
router.delete("/mine", verifyToken, verifyDoctor, async function (req, res) {
  const doctor = await Doctor.findOne({ userId: req.user._id });
  if (!doctor) {
    return res.status(404).json({ message: "Profile not found" });
  }

  // a profile with any booking history is kept, so old records do not break
  const used = await Appointment.exists({ doctorId: doctor._id });
  if (used) {
    return res.status(400).json({ message: "You cannot delete a profile that has appointments" });
  }

  await doctor.deleteOne();
  res.json({ message: "Profile deleted" });
});

// GET /api/doctors/:id - public details page
router.get("/:id", async function (req, res) {
  const doctor = await Doctor.findOne({ _id: req.params.id, isVisible: true });
  if (!doctor) {
    return res.status(404).json({ message: "Doctor not found" });
  }
  res.json({ doctor: doctor });
});

// GET /api/doctors/:id/booked?date=2026-12-31 - which times are already taken
router.get("/:id/booked", async function (req, res) {
  const date = cleanText(req.query.date);
  if (isDate(date) === false) {
    return res.status(400).json({ message: "Invalid date" });
  }

  const appointments = await Appointment.find({ doctorId: req.params.id, date: date, holdsSlot: true });

  // collect only the times (no patient details are shared)
  const times = [];
  for (const appointment of appointments) {
    times.push(appointment.time);
  }
  res.json({ times: times });
});

module.exports = router;
