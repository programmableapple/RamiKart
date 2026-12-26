const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const verifyToken = require("../middleware/authMiddleware");
const upload = require("../middleware/uploadMiddleware");
const {
  loginLimiter,
  loginIpLimiter,
  registerLimiter,
  registerAttemptLimiter,
  passwordLimiter,
} = require("../middleware/rateLimiters");

router.post("/login", loginIpLimiter, loginLimiter, authController.login);
router.post("/logout", verifyToken, authController.logout);
router.post("/refresh", authController.refreshToken);
router.post('/register', registerAttemptLimiter, registerLimiter, authController.register);
router.post('/changepassword', verifyToken, passwordLimiter, authController.changePassword);
router.get('/settings', verifyToken, authController.getSettings);
router.patch('/settings', verifyToken, authController.updateSettings);
router.get('/profile', verifyToken, authController.getProfile);
router.patch('/profile', verifyToken, upload.single('avatar'), authController.updateProfile);
module.exports = router;
