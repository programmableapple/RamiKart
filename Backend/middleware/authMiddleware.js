const User = require("../models/User");
const { verifyAccessToken } = require("../utils/tokens");

const authenticate = async (req) => {
  const token = req.headers["authorization"]?.split(" ")[1];
  if (!token) return false;
  const decoded = await verifyAccessToken(token);
  const user = await User.findById(decoded.id).select("-password");
  if (!user) return false;
  req.user = user;
  req.sessionId = decoded.sid;
  return true;
};

const verifyToken = async (req, res, next) => {
  try {
    if (await authenticate(req)) return next();
    return res.status(401).json({ message: "Access token required" });
  } catch (err) {
    return res.status(401).json({ message: "Token is not valid" });
  }
};

/** For public routes that show more to a signed-in user: never rejects. */
const optionalAuth = async (req, res, next) => {
  try {
    await authenticate(req);
  } catch (err) {
    // treat an invalid token as a visitor
  }
  next();
};

module.exports = verifyToken;
module.exports.optionalAuth = optionalAuth;
