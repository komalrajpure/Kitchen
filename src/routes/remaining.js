const express = require('express');
const RemainingFood = require('../models/RemainingFood');
const { requireAuth, requireRole } = require('../middleware/auth');
const { dayRange, todayStr } = require('../utils/dayRange');
const { BUCKETS, bucketKey, enumerateBucketKeys } = require('../utils/bucketDates');

const router = express.Router();

// GET /api/remaining?station=&shift=&date= — incharge only, matches the Remaining Food screen
router.get('/', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, shift, date = todayStr() } = req.query;
  if (!station || !shift) return res.status(400).json({ error: 'station and shift query params are required' });

  const { start, end } = dayRange(date);
  const entries = await RemainingFood.find({ station, shift, createdAt: { $gte: start, $lte: end } })
    .sort({ createdAt: -1 });
  res.json(entries);
});

// POST /api/remaining  { station, shift, item, total, spent, unit, route } — mirrors saveRemaining()
// qty (the leftover/remaining amount) is computed server-side as total - spent.
router.post('/', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, shift, item, total, spent, unit, route } = req.body;
  if (!station || !shift || !item || total == null || spent == null || !unit || !route) {
    return res.status(400).json({ error: 'station, shift, item, total, spent, unit, route are required' });
  }
  if (total < 0 || spent < 0) return res.status(400).json({ error: 'total and spent must not be negative' });
  if (spent > total) return res.status(400).json({ error: 'spent cannot exceed total' });

  const qty = Math.round((total - spent) * 100) / 100;
  const entry = await RemainingFood.create({ station, shift, item, total, spent, qty, unit, route, recordedBy: req.user.id });
  res.status(201).json(entry);
});

// GET /api/remaining/history?station=&shift=&from=&to=&bucket=day|month|year
// Per-dish leftover totals (summed) for the History section on the Remaining Food screen.
router.get('/history', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, shift, from, to, bucket = 'month' } = req.query;
  if (!station || !shift || !from || !to) return res.status(400).json({ error: 'station, shift, from, and to query params are required' });
  if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });
  if (from > to) return res.status(400).json({ error: 'from must not be after to' });

  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T23:59:59.999Z`);
  const entries = await RemainingFood.find({ station, shift, createdAt: { $gte: start, $lte: end } });

  const byItem = {};
  for (const e of entries) {
    const dateStr = e.createdAt.toISOString().slice(0, 10);
    const key = bucketKey(dateStr, bucket);
    if (!byItem[e.item]) byItem[e.item] = { unit: e.unit, totals: {} };
    byItem[e.item].totals[key] = (byItem[e.item].totals[key] || 0) + e.qty;
  }

  const keys = enumerateBucketKeys(from, to, bucket);
  const result = Object.entries(byItem)
    .map(([item, { unit, totals }]) => ({
      item,
      unit,
      series: keys.map((k) => ({ period: k, total: Math.round((totals[k] || 0) * 100) / 100 }))
    }))
    .sort((a, b) => a.item.localeCompare(b.item));

  res.json(result);
});

module.exports = router;
