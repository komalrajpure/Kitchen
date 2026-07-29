const express = require('express');
const CookingItem = require('../models/CookingItem');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const STATUSES = ['Prepping', 'Cooking', 'Ready', 'Served'];

// GET /api/cooking?station=&shift=
router.get('/', requireAuth, async (req, res) => {
  const { station, shift } = req.query;
  if (!station || !shift) return res.status(400).json({ error: 'station and shift query params are required' });

  const items = await CookingItem.find({ station, shift }).sort({ updatedAt: -1 });
  res.json(items);
});

// PATCH /api/cooking/:id/advance — moves status one step forward (mirrors the frontend's advance())
router.patch('/:id/advance', requireAuth, async (req, res) => {
  const item = await CookingItem.findById(req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });

  const nextIdx = Math.min(STATUSES.indexOf(item.status) + 1, STATUSES.length - 1);
  item.status = STATUSES[nextIdx];
  await item.save();
  res.json(item);
});

module.exports = router;
