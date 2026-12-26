const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

const MINUTE = 60 * 1000;
const base = {
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again later." },
};

// 10 wrong passwords per account per address, successful logins don't count
const loginLimiter = rateLimit({
  ...base,
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) =>
    `${ipKeyGenerator(req.ip)}|${String(req.body?.emailOrUsername).trim().toLowerCase().slice(0, 254)}`,
});

// Stops one address from trying many different accounts
const loginIpLimiter = rateLimit({
  ...base,
  windowMs: 15 * MINUTE,
  limit: 100,
  skipSuccessfulRequests: true,
});

const registerLimiter = rateLimit({ ...base, windowMs: 60 * MINUTE, limit: 20 });

// Runs after authentication, so it counts per user
const passwordLimiter = rateLimit({
  ...base,
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user.id,
});

module.exports = { loginLimiter, loginIpLimiter, registerLimiter, passwordLimiter };
