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

// 20 new accounts per hour per address. Rejected sign-ups don't count here,
// so a taken email or a typo doesn't lock anyone out
const registerLimiter = rateLimit({
  ...base,
  windowMs: 60 * MINUTE,
  limit: 20,
  skipFailedRequests: true,
});

// Stops one address from checking many emails to see which have accounts
const registerAttemptLimiter = rateLimit({ ...base, windowMs: 15 * MINUTE, limit: 100 });

// Runs after authentication, so it counts per user
const passwordLimiter = rateLimit({
  ...base,
  windowMs: 15 * MINUTE,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user.id,
});

module.exports = {
  loginLimiter,
  loginIpLimiter,
  registerLimiter,
  registerAttemptLimiter,
  passwordLimiter,
};
