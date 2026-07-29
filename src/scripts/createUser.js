// One-off CLI script to create the first user(s), since POST /api/auth/users
// requires an existing incharge token — bootstrapping needs a way in.
//
// Usage:
//   node src/scripts/createUser.js <username> <password> <name> <role: cook|incharge> <station>
//
// Example:
//   node src/scripts/createUser.js priya.incharge secret123 "Priya Nair" incharge "Central Kitchen · Main Campus"

require('dotenv').config();
const bcrypt = require('bcryptjs');
const { connectDB } = require('../db');
const User = require('../models/User');
const mongoose = require('mongoose');

async function main() {
  const [username, password, name, role, station] = process.argv.slice(2);
  if (!username || !password || !name || !role || !station) {
    console.error('Usage: node src/scripts/createUser.js <username> <password> <name> <role: cook|incharge> <station>');
    process.exit(1);
  }
  if (!['cook', 'incharge'].includes(role)) {
    console.error('role must be "cook" or "incharge"');
    process.exit(1);
  }

  await connectDB();

  const existing = await User.findOne({ username: username.toLowerCase() });
  if (existing) {
    console.error(`User "${username}" already exists`);
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ username: username.toLowerCase(), passwordHash, name, role, station });
  console.log(`Created user: ${user.username} (${user.role}) at ${user.station}`);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
