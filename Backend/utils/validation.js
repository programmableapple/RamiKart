const isId = (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

/** Route middleware: reject malformed ids with a 400 instead of a database error. */
const validateId = (param) => (req, res, next) => {
  if (!isId(req.params[param])) {
    return res.status(400).json({ success: false, message: "Invalid id" });
  }
  next();
};

const cleanString = (value) => (typeof value === "string" ? value.trim() : "");

const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Read ?page= and ?limit=, keeping both within safe bounds. */
const getPaging = (query, defaultLimit = 50, maxLimit = 100) => {
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || defaultLimit, 1), maxLimit);
  const page = Math.min(Math.max(parseInt(query.page, 10) || 1, 1), 100000);
  return { limit, skip: (page - 1) * limit };
};

const MIN_PASSWORD = 8;
/** Returns an error message, or null when the password is acceptable. */
const passwordError = (password) => {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    return `Password must be at least ${MIN_PASSWORD} characters`;
  }
  // bcrypt ignores everything past 72 bytes
  if (Buffer.byteLength(password) > 72) return "Password is too long";
  return null;
};

module.exports = { isId, validateId, cleanString, isEmail, escapeRegex, getPaging, passwordError };
