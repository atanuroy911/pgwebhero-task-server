// jsonwebtoken creates and checks login tokens
const jwt = require("jsonwebtoken");
// the User model, to read the latest user data
const User = require("../models/User");

// Middleware: runs before a private API and checks the login token
async function verifyToken(req, res, next) {
  // the browser sends: "Authorization: Bearer <token>"
  const header = req.headers.authorization || "";

  // no token means the person is not logged in
  if (header.startsWith("Bearer ") === false) {
    return res.status(401).json({ message: "Please log in first" });
  }

  // remove the word "Bearer " to keep only the token
  const token = header.replace("Bearer ", "");

  // this will hold the data saved inside the token
  let data;

  try {
    // throws an error if the token is fake or expired
    data = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    return res.status(401).json({ message: "Your session has expired, please log in again" });
  }

  // read the user from the database, so blocking and role changes work immediately
  const user = await User.findById(data.userId);

  // the account does not exist anymore
  if (!user) {
    return res.status(401).json({ message: "Account not found" });
  }

  // blocked users cannot use any private API
  if (user.isBlocked) {
    return res.status(403).json({ message: "Your account is blocked" });
  }

  // save the user on the request so the next function can use it
  req.user = user;

  // continue to the next function
  next();
}

// Middleware: only admins may pass (use after verifyToken)
function verifyAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Only admin can do this" });
  }
  next();
}

// Middleware: only doctors may pass (use after verifyToken)
function verifyDoctor(req, res, next) {
  if (req.user.role !== "doctor") {
    return res.status(403).json({ message: "Only doctors can do this" });
  }
  next();
}

// Middleware: only patients may pass (use after verifyToken)
function verifyPatient(req, res, next) {
  if (req.user.role !== "patient") {
    return res.status(403).json({ message: "Only patients can do this" });
  }
  next();
}

// share the middleware with the route files
module.exports = { verifyToken, verifyAdmin, verifyDoctor, verifyPatient };
