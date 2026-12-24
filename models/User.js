// mongoose helps us talk to MongoDB
const mongoose = require("mongoose");

// The shape of one user saved in the database
const userSchema = new mongoose.Schema(
  {
    // full name of the user
    name: { type: String, required: true, trim: true },
    // email must be different for every user
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // we never save the real password, only its hash (empty for Google users)
    passwordHash: { type: String, default: "" },
    // filled only when the user logs in with Google
    googleId: { type: String, default: "" },
    // what this user is allowed to do
    role: { type: String, enum: ["patient", "doctor", "admin"], default: "patient" },
    // the admin can block a user
    isBlocked: { type: Boolean, default: false },
  },
  // adds "createdAt" and "updatedAt" automatically
  { timestamps: true }
);

// create the "users" collection and share it with other files
module.exports = mongoose.model("User", userSchema);
