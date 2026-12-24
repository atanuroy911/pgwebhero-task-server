// load the secret values from the ".env" file
require("dotenv").config({ quiet: true });

// express creates the API server
const express = require("express");
// mongoose connects to MongoDB
const mongoose = require("mongoose");
// cors allows our website (another address) to call this server
const cors = require("cors");

// stop early if an important secret is missing
if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) {
  console.log("Please set MONGODB_URI and JWT_SECRET in the .env file");
  process.exit(1);
}

// create the app
const app = express();

// only our website may call the API from a browser
app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:3000" }));
// read JSON data sent in requests
app.use(express.json());

// simple route to check that the server is alive
app.get("/", function (req, res) {
  res.json({ message: "Doctor appointment API is running" });
});

// Make sure the database is connected before any route runs.
// Hosts like Vercel start the app only when a request arrives, so we connect here.
// Calling connect again when already connected does nothing.
app.use(async function (req, res, next) {
  // SAFETY: always use our own database name, so other data on the same
  // MongoDB server is never read or changed
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.DB_NAME || "pgheroweb_doctor_app",
  });
  next();
});

// connect each group of routes to its address
app.use("/api/auth", require("./routes/auth"));
app.use("/api/doctors", require("./routes/doctors"));
app.use("/api/appointments", require("./routes/appointments"));
app.use("/api/payments", require("./routes/payments"));
app.use("/api/admin", require("./routes/admin"));

// any other address
app.use(function (req, res) {
  res.status(404).json({ message: "Not found" });
});

// ERROR HANDLER: Express 5 sends errors from async routes here automatically,
// so the routes do not need try/catch everywhere
app.use(function (error, req, res, next) {
  // 11000 is MongoDB's "this value already exists" error
  if (error.code === 11000) {
    return res.status(409).json({ message: "Already taken (this slot or email is in use)" });
  }
  // a badly written id in the address
  if (error.name === "CastError") {
    return res.status(400).json({ message: "Invalid id" });
  }
  // data that does not match the model
  if (error.name === "ValidationError") {
    return res.status(400).json({ message: error.message });
  }
  // print the problem for the developer
  console.log(error);
  // send a safe message to the user
  res.status(error.status || 500).json({ message: "Something went wrong on the server" });
});

// start listening for requests
const port = process.env.PORT || 5000;
app.listen(port, function () {
  console.log("Server running on port " + port);
});

// share the app (hosts like Vercel can use it)
module.exports = app;
