// Run once with "npm run seed" to create the admin and some sample doctors
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const User = require("./models/User");
const Doctor = require("./models/Doctor");
// loaded so the "no double booking" index is created too
require("./models/Appointment");

// sample data: name, specialty, fee, years of experience
const sampleDoctors = [
  ["Dr. Ayesha Rahman", "Cardiology", 40, 12],
  ["Dr. Imran Hossain", "Dermatology", 25, 7],
  ["Dr. Nusrat Jahan", "Pediatrics", 20, 9],
  ["Dr. Kamal Uddin", "Orthopedics", 35, 15],
  ["Dr. Farzana Akter", "Gynecology", 30, 11],
  ["Dr. Tanvir Ahmed", "Neurology", 50, 14],
  ["Dr. Sadia Islam", "Medicine", 15, 4],
  ["Dr. Rafiq Chowdhury", "Cardiology", 45, 20],
];

// create a user only if the email is not used yet
async function makeUser(name, email, password, role) {
  let user = await User.findOne({ email: email });
  if (!user) {
    const passwordHash = await bcrypt.hash(password, 10);
    user = await User.create({ name: name, email: email, passwordHash: passwordHash, role: role });
  }
  return user;
}

async function seed() {
  // the admin login comes from .env so it is not written in the code
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env");
  }

  // SAFETY: use only this app's own database. This script only ADDS missing data,
  // it never deletes anything
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.DB_NAME || "pgheroweb_doctor_app",
  });
  // build the unique indexes before adding data
  for (const name of mongoose.modelNames()) {
    await mongoose.model(name).init();
  }

  await makeUser("Admin", process.env.ADMIN_EMAIL.toLowerCase(), process.env.ADMIN_PASSWORD, "admin");
  // demo patient for testing
  await makeUser("Demo Patient", "patient@example.com", "patient123", "patient");

  // make one user and one profile for each sample doctor
  for (let i = 0; i < sampleDoctors.length; i++) {
    const item = sampleDoctors[i];
    const user = await makeUser(item[0], "doctor" + (i + 1) + "@example.com", "doctor123", "doctor");
    const old = await Doctor.findOne({ userId: user._id });
    if (!old) {
      await Doctor.create({
        userId: user._id,
        name: item[0],
        specialty: item[1],
        fee: item[2],
        experience: item[3],
        about: item[0] + " is a " + item[1] + " specialist.",
        slots: ["09:00", "10:00", "11:00", "14:00", "17:00", "20:00"],
      });
    }
  }

  console.log("Seed finished");
  await mongoose.disconnect();
}

seed().catch(function (error) {
  console.log("Seed failed:", error.message);
  process.exit(1);
});
