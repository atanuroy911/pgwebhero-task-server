// Small functions to check the data sent by the user

// returns the value as trimmed text, or "" if it is not text
function cleanText(value) {
  // reject objects and arrays, this also stops database injection tricks
  if (typeof value !== "string") {
    return "";
  }
  return value.trim();
}

// true if the text looks like an email address
function isEmail(value) {
  // something @ something . something
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// true if the text is a real date like "2026-12-31"
function isDate(value) {
  // must be 4 digits - 2 digits - 2 digits
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) === false) {
    return false;
  }
  // build a date from the text
  const date = new Date(value + "T00:00:00Z");
  // an impossible month gives an invalid date
  if (isNaN(date.getTime())) {
    return false;
  }
  // "2026-02-31" would turn into March, so compare with the original text
  return date.toISOString().slice(0, 10) === value;
}

// true if the text is a 24 hour time like "09:30"
function isTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// today's date at the clinic, like "2026-12-31"
function getTodayText() {
  // "en-CA" prints dates as year-month-day
  return new Date().toLocaleDateString("en-CA", {
    timeZone: process.env.CLINIC_TIMEZONE || "Asia/Dhaka",
  });
}

// the time right now at the clinic, like "14:05"
function getNowTimeText() {
  // "en-GB" prints 24 hour time
  return new Date().toLocaleTimeString("en-GB", {
    timeZone: process.env.CLINIC_TIMEZONE || "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// true if this date and time is already over
function isPast(date, time) {
  const today = getTodayText();
  // an earlier day (year-month-day text can be compared directly)
  if (date < today) {
    return true;
  }
  // today, but the time has passed
  if (date === today && time <= getNowTimeText()) {
    return true;
  }
  return false;
}

// share the functions with other files
module.exports = { cleanText, isEmail, isDate, isTime, getTodayText, isPast };
