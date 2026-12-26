const jwt = require("jsonwebtoken");
const Session = require("../models/Session");

const ALGORITHM = "HS256";
const REFRESH_DAYS = 7;

// Both tokens carry the session id (sid), so deleting the session revokes them.
const signAccessToken = (userId, sessionId) =>
  jwt.sign({ id: String(userId), sid: String(sessionId) }, process.env.ACCESS_TOKEN_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: "15m",
  });

const signRefreshToken = (userId, sessionId) =>
  jwt.sign({ id: String(userId), sid: String(sessionId) }, process.env.REFRESH_TOKEN_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: `${REFRESH_DAYS}d`,
  });

/** Create a session for one login and return its tokens. */
const startSession = async (userId) => {
  const session = await Session.create({
    userId,
    expiresAt: new Date(Date.now() + REFRESH_DAYS * 24 * 60 * 60 * 1000),
  });
  return {
    accessToken: signAccessToken(userId, session._id),
    refreshToken: signRefreshToken(userId, session._id),
  };
};

/** Verify a token and that its session still exists. Throws when either fails. */
const verifyWithSession = async (token, secret) => {
  const decoded = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
  if (!decoded.id || !decoded.sid) throw new Error("Invalid token");
  const session = await Session.exists({ _id: decoded.sid, userId: decoded.id });
  if (!session) throw new Error("Session has ended");
  return decoded;
};

const verifyAccessToken = (token) => verifyWithSession(token, process.env.ACCESS_TOKEN_SECRET);
const verifyRefreshToken = (token) => verifyWithSession(token, process.env.REFRESH_TOKEN_SECRET);

module.exports = { signAccessToken, startSession, verifyAccessToken, verifyRefreshToken };
