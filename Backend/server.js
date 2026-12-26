require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const express = require("express");
const http = require("http");
const path = require("path");
const cors = require("cors"); // ✅ Import CORS
const connectDB = require("./config/db");
const logger = require("./controllers/logger");
const requestLogger = require("./middleware/requestLogger");
const { initializeSocket } = require("./socket");

// Refuse to start with missing or guessable token secrets
for (const name of ["ACCESS_TOKEN_SECRET", "REFRESH_TOKEN_SECRET"]) {
  if ((process.env[name] || "").length < 32) {
    logger.error(`${name} is missing or shorter than 32 characters. See .env.example.`);
    process.exit(1);
  }
}

const app = express();
app.disable("x-powered-by");
const server = http.createServer(app);

// ✅ List of allowed origins
const allowedOrigins = [
  "http://localhost:3000",
  process.env.FRONTEND_URL
].filter(Boolean); // Remove undefined values

// ✅ CORS middleware usage
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);

    // Check against allowed origins list
    if (allowedOrigins.indexOf(origin) !== -1) {
      return callback(null, true);
    }

    // Allow ngrok domains dynamically
    if (origin.endsWith('.ngrok-free.app') || origin.endsWith('.ngrok.io') || origin.endsWith('.ngrok-free.dev')) {
      return callback(null, true);
    }

    const error = new Error('The CORS policy for this site does not allow access from the specified Origin.');
    error.status = 403;
    return callback(error, false);
  },
  credentials: true,
  methods: "GET,POST,PUT,PATCH,DELETE",
  allowedHeaders: "Content-Type,Authorization"
}));

// Built-in middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Custom middleware
app.use(requestLogger);

// Serve uploaded images statically
// The headers stop a browser from ever running an uploaded file as a page or script
app.use("/uploads", express.static(path.join(__dirname, "uploads"), {
  setHeaders: (res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  }
}));

// Routes
app.use("/api/auth", require("./routes/authRoutes"));
app.use("/api/listings", require("./routes/listingRoutes"));
const orderRoutes = require('./routes/ordersRoutes');
app.use('/api/orders', orderRoutes);
const favoritesRoutes = require('./routes/favoritesRoutes');
app.use('/api/favorites', favoritesRoutes);
const messageRoutes = require('./routes/messageRoutes');
app.use('/api/messages', messageRoutes);

// Initialize Socket.IO
app.set("io", initializeSocket(server, allowedOrigins));

// Default route for testing
app.get("/", (req, res) => {
  res.send("API is running...");
});

// Start server (use `server.listen` instead of `app.listen` for Socket.IO)
// Errors that no route handled: bad JSON, rejected uploads, blocked origins
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.name === "MulterError" ? 400 : err.status || 500;
  if (status >= 500) logger.error("Unhandled Error: " + err.message);
  res.status(status).json({ message: status >= 500 ? "Server error" : err.message });
});

const PORT = process.env.PORT || 5000;
// HOST limits who can connect: 127.0.0.1 is this computer only, unset is the whole network
connectDB().then(() => {
  server.listen(PORT, process.env.HOST, () => logger.success(`Server running on port ${PORT}`));
});
