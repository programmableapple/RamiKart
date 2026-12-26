const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs/promises");
const logger = require("../controllers/logger");

const UPLOAD_DIR = path.join(__dirname, "../uploads");
const MAX_FILE_SIZE = 5 * 1024 * 1024;

// Files stay in memory until their contents have been checked
const multerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 10 },
});

/** Work out the image type from the file's own bytes; the sender's label can't be trusted. */
const detectExtension = (buffer) => {
  const text = (start, end) => buffer.toString("latin1", start, end);
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return ".jpg";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return ".png";
  if (["GIF87a", "GIF89a"].includes(text(0, 6))) return ".gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return ".webp";
  if (text(4, 8) === "ftyp" && ["avif", "avis"].includes(text(8, 12))) return ".avif";
  return null;
};

const saveImages = async (req, res, next) => {
  const files = req.files || (req.file ? [req.file] : []);
  const extensions = files.map((file) => detectExtension(file.buffer));
  if (extensions.includes(null)) {
    return res.status(400).json({ message: "Only JPG, PNG, GIF, WebP or AVIF images are allowed" });
  }

  const saved = [];
  const removeSaved = () =>
    Promise.all(saved.map((file) => fs.unlink(file).catch((err) =>
      logger.error("Upload cleanup error: " + err.message))));

  try {
    for (const [i, file] of files.entries()) {
      file.filename = `${Date.now()}-${crypto.randomUUID()}${extensions[i]}`;
      const target = path.join(UPLOAD_DIR, file.filename);
      await fs.writeFile(target, file.buffer, { flag: "wx" });
      saved.push(target);
      delete file.buffer;
    }
  } catch (err) {
    await removeSaved();
    return next(err);
  }

  // Don't keep images from a request that was then rejected
  res.on("finish", () => {
    if (res.statusCode >= 400) removeSaved();
  });
  next();
};

module.exports = {
  array: (field, max) => [multerUpload.array(field, max), saveImages],
  single: (field) => [multerUpload.single(field), saveImages],
};
