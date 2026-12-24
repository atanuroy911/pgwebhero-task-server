// mongoose helps us talk to MongoDB
const mongoose = require("mongoose");

// The public profile of a doctor (this is what patients browse and book)
const doctorSchema = new mongoose.Schema(
  {
    // which user account owns this profile (one profile per user)
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    // name shown to patients
    name: { type: String, required: true },
    // for example "Cardiology"
    specialty: { type: String, required: true },
    // consultation fee
    fee: { type: Number, required: true },
    // years of experience
    experience: { type: Number, required: true },
    // short description
    about: { type: String, default: "" },
    // times the doctor works every day, for example ["09:00", "10:00"]
    slots: { type: [String], required: true },
    // false when the admin blocks the doctor or changes their role
    isVisible: { type: Boolean, default: true },
  },
  // adds "createdAt" and "updatedAt" automatically
  { timestamps: true }
);

// create the "doctors" collection and share it with other files
module.exports = mongoose.model("Doctor", doctorSchema);
