// Routes for register, login and Google login
const express = require("express");
// bcrypt turns passwords into safe hashes
const bcrypt = require("bcryptjs");
// jsonwebtoken creates the login token
const jwt = require("jsonwebtoken");
// Google's library that checks a Google login is real
const { OAuth2Client } = require("google-auth-library");
// our database model
const User = require("../models/User");
// our helpers
const { verifyToken } = require("../middleware/auth");
const { cleanText, isEmail } = require("../helpers/validate");

// a router is a small group of routes
const router = express.Router();

// makes the object we send to the browser (never send the password hash)
function publicUser(user) {
  return { id: user._id, name: user.name, email: user.email, role: user.role };
}

// sends a new token and the user to the browser
function sendLogin(res, user) {
  // the token holds the user id and is signed with our secret
  const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: "7d" });
  res.json({ token: token, user: publicUser(user) });
}

// POST /api/auth/register - create a new patient account
router.post("/register", async function (req, res) {
  // use an empty object if nothing was sent
  const body = req.body || {};
  // read and clean the input
  const name = cleanText(body.name);
  const email = cleanText(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  // server side validation
  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({ message: "Name must be 2 to 60 letters" });
  }
  if (isEmail(email) === false) {
    return res.status(400).json({ message: "Please enter a valid email" });
  }
  if (password.length < 6 || password.length > 72) {
    return res.status(400).json({ message: "Password must be 6 to 72 characters" });
  }

  // one email can only have one account
  const oldUser = await User.findOne({ email: email });
  if (oldUser) {
    return res.status(409).json({ message: "This email is already registered" });
  }

  // hash the password (10 = how much work, higher is slower and safer)
  const passwordHash = await bcrypt.hash(password, 10);
  // everyone starts as a patient, only an admin can change the role
  const user = await User.create({ name: name, email: email, passwordHash: passwordHash });

  sendLogin(res, user);
});

// POST /api/auth/login - email and password login
router.post("/login", async function (req, res) {
  const body = req.body || {};
  const email = cleanText(body.email).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  // find the account
  const user = await User.findOne({ email: email });

  // compare only when the account has a password (Google accounts do not)
  let passwordIsRight = false;
  if (user && user.passwordHash) {
    passwordIsRight = await bcrypt.compare(password, user.passwordHash);
  }

  // same message for both cases, so nobody can guess which emails exist
  if (passwordIsRight === false) {
    return res.status(401).json({ message: "Wrong email or password" });
  }
  if (user.isBlocked) {
    return res.status(403).json({ message: "Your account is blocked" });
  }

  sendLogin(res, user);
});

// POST /api/auth/google - login with a Google account
router.post("/google", async function (req, res) {
  const body = req.body || {};
  // "credential" is the signed proof Google gave to the browser
  const credential = cleanText(body.credential);

  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(500).json({ message: "Google login is not set up on the server" });
  }

  // this will hold the details Google confirms
  let google;
  try {
    const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
    // check the proof is real and was made for our website
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    google = ticket.getPayload();
  } catch (error) {
    return res.status(401).json({ message: "Google login failed" });
  }

  // Google must have confirmed the email belongs to this person
  if (!google.email_verified) {
    return res.status(401).json({ message: "Your Google email is not verified" });
  }

  const email = google.email.toLowerCase();
  // is there already an account with this email?
  let user = await User.findOne({ email: email });

  if (!user) {
    // first time: create a patient account
    user = await User.create({ name: google.name || email, email: email, googleId: google.sub });
  } else if (!user.googleId) {
    // SECURITY: we never verified emails at registration, so someone else could have
    // made this account. Google proves the real owner, so remove the old password.
    user.googleId = google.sub;
    user.passwordHash = "";
    await user.save();
  }

  if (user.isBlocked) {
    return res.status(403).json({ message: "Your account is blocked" });
  }

  sendLogin(res, user);
});

// GET /api/auth/me - who am I? (used by the private pages)
router.get("/me", verifyToken, function (req, res) {
  res.json({ user: publicUser(req.user) });
});

module.exports = router;
