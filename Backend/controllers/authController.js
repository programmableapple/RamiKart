const bcrypt = require("bcryptjs");
const User = require("../models/User");
const Session = require("../models/Session");
const logger = require("./logger");
const { signAccessToken, startSession, verifyRefreshToken } = require("../utils/tokens");
const { cleanString, isEmail, passwordError } = require("../utils/validation");

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{2,30}$/;
const USERNAME_MESSAGE = "Username must be 2-30 letters, numbers, dots, dashes or underscores";

// Matches regardless of upper or lower case
const findIgnoringCase = (filter) =>
  User.findOne(filter).collation({ locale: "en", strength: 2 });

/** Close live chat connections that belong to ended sessions. */
const disconnectSessions = (req, sessionIds) => {
  const io = req.app.get("io");
  sessionIds.forEach((id) => io?.in(`session:${id}`).disconnectSockets(true));
};

exports.register = async (req, res) => {
  const { password } = req.body || {};
  const name = cleanString(req.body?.name);
  const userName = cleanString(req.body?.userName);
  const email = cleanString(req.body?.email).toLowerCase();

  if (!name || name.length > 100) return res.status(400).json({ message: "Name is required" });
  if (!USERNAME_PATTERN.test(userName)) return res.status(400).json({ message: USERNAME_MESSAGE });
  if (!isEmail(email)) return res.status(400).json({ message: "Email is invalid" });
  const badPassword = passwordError(password);
  if (badPassword) return res.status(400).json({ message: badPassword });

  try {
    if (await findIgnoringCase({ email })) {
      logger.warning(`Registration attempt with existing email: ${email}`);
      return res.status(400).json({ message: 'Email already in use' });
    }

    if (await findIgnoringCase({ userName })) {
      logger.warning(`Registration attempt with existing username: ${userName}`);
      return res.status(400).json({ message: 'Username already in use' });
    }

    // Everyone registers as a normal user. Admins are made with: npm run make-admin -- <email>
    const newUser = await User.create({ name, userName, email, password, role: 'user' });
    const tokens = await startSession(newUser._id);

    logger.success(`New user registered: ${email}`);

    res.status(201).json({
      message: 'User registered successfully',
      user: {
        id: newUser._id,
        name: newUser.name,
        userName: newUser.userName,
        email: newUser.email,
        role: newUser.role
      },
      ...tokens
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: 'Email or username already in use' });
    }
    logger.error('Registration Error: ' + err.message);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.login = async (req, res) => {
  const { emailOrUsername, password } = req.body || {};

  // Only plain text: an object here would be run as a database query
  if (typeof emailOrUsername !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "Invalid credentials" });
  }

  try {
    const identifier = emailOrUsername.trim();
    const user = await User.findOne({
      $or: [
        { email: identifier.toLowerCase() },
        { email: identifier },
        { userName: identifier }
      ]
    });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      logger.warning(`Login failed for ${identifier.slice(0, 254)}`);
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const tokens = await startSession(user._id);

    logger.info(`║ ✅ User ${user.email} logged in successfully`);

    res.json({
      message: "Login successful",
      ...tokens,
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        userName: user.userName,
        role: user.role
      }
    });
  } catch (err) {
    logger.error("Login Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }
};

exports.logout = async (req, res) => {
  try {
    await Session.deleteOne({ _id: req.sessionId });
    disconnectSessions(req, [req.sessionId]);
    logger.info(`║ ✅ User ${req.user.name} logged out and session cleared`);

    res.status(200).json({ message: "Logged out" });
  } catch (err) {
    logger.error("Logout Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }
};

exports.refreshToken = async (req, res) => {
  const { token } = req.body || {};
  if (typeof token !== "string") return res.sendStatus(401);

  try {
    const decoded = await verifyRefreshToken(token);
    await Session.updateOne({ _id: decoded.sid }, { lastActive: new Date() });
    res.json({ accessToken: signAccessToken(decoded.id, decoded.sid) });
  } catch (err) {
    res.sendStatus(403);
  }
};

exports.changePassword = async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};
  if (typeof oldPassword !== "string") {
    return res.status(400).json({ message: "Incorrect old password" });
  }
  const badPassword = passwordError(newPassword);
  if (badPassword) return res.status(400).json({ message: badPassword });

  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const isMatch = await bcrypt.compare(oldPassword, user.password);
    if (!isMatch) return res.status(400).json({ message: "Incorrect old password" });

    user.password = newPassword;
    await user.save();

    // Sign out every other device, keep this one
    const others = await Session.find({ userId: user._id, _id: { $ne: req.sessionId } }).select("_id");
    const otherIds = others.map((session) => session._id);
    await Session.deleteMany({ _id: { $in: otherIds } });
    disconnectSessions(req, otherIds);

    logger.info(`║ ✅ Password changed successfully for user ${user.email}`);
    res.status(200).json({ message: "Password changed successfully" });
  }
  catch (err) {
    logger.error("Change Password Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }

}

/**
 * GET /api/auth/settings
 * Retrieve the current user's settings.
 */
exports.getSettings = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('settings');
    if (!user) return res.status(404).json({ message: "User not found" });

    // Provide defaults if settings don't exist yet (for pre-existing users)
    const defaults = {
      theme: 'system',
      language: 'en',
      privacy: {
        profileVisibility: 'public',
        activityStatus: true,
        showEmail: false,
      },
      appearance: {
        reducedMotion: false,
        highContrast: false,
        fontSize: 'medium',
      },
    };

    const settings = user.settings || defaults;
    res.json({ settings });
  } catch (err) {
    logger.error("Get Settings Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }
};

/**
 * PATCH /api/auth/settings
 * Update the current user's settings (deep merge).
 */
exports.updateSettings = async (req, res) => {
  try {
    const userId = req.user.id;
    const incoming = req.body || {};

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    // Deep merge: only update fields that are provided
    if (!user.settings) {
      user.settings = {};
    }

    if (incoming.theme !== undefined) user.settings.theme = incoming.theme;
    if (incoming.language !== undefined) user.settings.language = incoming.language;

    if (incoming.privacy) {
      if (!user.settings.privacy) user.settings.privacy = {};
      if (incoming.privacy.profileVisibility !== undefined)
        user.settings.privacy.profileVisibility = incoming.privacy.profileVisibility;
      if (incoming.privacy.activityStatus !== undefined)
        user.settings.privacy.activityStatus = incoming.privacy.activityStatus;
      if (incoming.privacy.showEmail !== undefined)
        user.settings.privacy.showEmail = incoming.privacy.showEmail;
    }

    if (incoming.appearance) {
      if (!user.settings.appearance) user.settings.appearance = {};
      if (incoming.appearance.reducedMotion !== undefined)
        user.settings.appearance.reducedMotion = incoming.appearance.reducedMotion;
      if (incoming.appearance.highContrast !== undefined)
        user.settings.appearance.highContrast = incoming.appearance.highContrast;
      if (incoming.appearance.fontSize !== undefined)
        user.settings.appearance.fontSize = incoming.appearance.fontSize;
    }

    user.markModified('settings');
    await user.save();

    logger.info(`║ ✅ Settings updated for user ${user.email}`);
    res.json({ message: "Settings updated successfully", settings: user.settings });
  } catch (err) {
    if (err.name === "ValidationError") return res.status(400).json({ message: "Invalid setting" });
    logger.error("Update Settings Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }
};

/**
 * GET /api/auth/profile
 * Retrieve the current user's profile.
 */
exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password -settings');
    if (!user) return res.status(404).json({ message: "User not found" });

    res.json({
      profile: {
        _id: user._id,
        name: user.name,
        userName: user.userName,
        email: user.email,
        bio: user.bio || '',
        location: user.location || '',
        phone: user.phone || '',
        website: user.website || '',
        avatar: user.avatar || '',
        role: user.role,
      }
    });
  } catch (err) {
    logger.error("Get Profile Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }
};

/**
 * PATCH /api/auth/profile
 * Update the current user's profile (supports avatar file upload).
 */
exports.updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    // Trim the text fields that were sent; the others stay undefined
    const { name, userName, email, bio, location, phone, website } = Object.fromEntries(
      Object.entries(req.body || {}).map(([key, value]) => [key, cleanString(value)])
    );

    if (name !== undefined && (!name || name.length > 100)) {
      return res.status(400).json({ message: "Name is required" });
    }

    // Check if email is being changed and is unique
    if (email && email.toLowerCase() !== user.email.toLowerCase()) {
      if (!isEmail(email)) return res.status(400).json({ message: "Email is invalid" });
      if (await findIgnoringCase({ email })) return res.status(400).json({ message: "Email already in use" });
      user.email = email.toLowerCase();
    }

    // Check if username is being changed and is unique
    if (userName && userName !== user.userName) {
      if (!USERNAME_PATTERN.test(userName)) return res.status(400).json({ message: USERNAME_MESSAGE });
      const taken = await findIgnoringCase({ userName, _id: { $ne: user._id } });
      if (taken) return res.status(400).json({ message: "Username already taken" });
      user.userName = userName;
    }

    if (name !== undefined) user.name = name;
    if (bio !== undefined) user.bio = bio;
    if (location !== undefined) user.location = location;
    if (phone !== undefined) user.phone = phone;
    if (website !== undefined) user.website = website;

    // Handle avatar upload
    if (req.file) {
      user.avatar = `/uploads/${req.file.filename}`;
    }

    await user.save();

    logger.info(`║ ✅ Profile updated for user ${user.email}`);
    res.json({
      message: "Profile updated successfully",
      profile: {
        _id: user._id,
        name: user.name,
        userName: user.userName,
        email: user.email,
        bio: user.bio,
        location: user.location,
        phone: user.phone,
        website: user.website,
        avatar: user.avatar,
        role: user.role,
      }
    });
  } catch (err) {
    logger.error("Update Profile Error: " + err.message);
    res.status(500).json({ message: "Server error" });
  }
};