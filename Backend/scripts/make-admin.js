// Usage: npm run make-admin -- someone@example.com
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const User = require("../models/User");

const run = async () => {
  const email = (process.argv[2] || "").trim().toLowerCase();
  if (!email) throw new Error("Usage: npm run make-admin -- <email>");
  await mongoose.connect(process.env.MONGO_URI);
  const user = await User.findOneAndUpdate({ email }, { role: "admin" }, { returnDocument: 'after' })
    .collation({ locale: "en", strength: 2 });
  if (!user) throw new Error(`No account found for ${email}. Register it first.`);
  console.log(`${user.email} is now an admin.`);
};

run()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
