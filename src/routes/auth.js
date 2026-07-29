const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

function signToken(user) {
  return jwt.sign(
    { id: user._id, username: user.username, name: user.name, role: user.role, station: user.station },
    process.env.JWT_SECRET,
    { expiresIn: '12h' }
  );
}

// POST /api/auth/login  { username, password }
router.post('/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username and password are required' });

  const user = await User.findOne({ username: username.toLowerCase() });
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });

  res.json({ token: signToken(user), user: { id: user._id, username: user.username, name: user.name, role: user.role, station: user.station } });
});

// GET /api/auth/me — whoami, for the frontend to restore session on load
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/users — incharge-only, creates a new cook/incharge account
router.post('/users', requireAuth, requireRole('incharge'), async (req, res) => {
  const { username, password, name, role, station } = req.body;
  if (!username || !password || !name || !role || !station) {
    return res.status(400).json({ error: 'username, password, name, role, station are required' });
  }
  if (!['cook', 'incharge'].includes(role)) return res.status(400).json({ error: 'role must be cook or incharge' });

  const existing = await User.findOne({ username: username.toLowerCase() });
  if (existing) return res.status(409).json({ error: 'username already exists' });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({ username: username.toLowerCase(), passwordHash, name, role, station });
  res.status(201).json({ id: user._id, username: user.username, name: user.name, role: user.role, station: user.station });
});

module.exports = router;
