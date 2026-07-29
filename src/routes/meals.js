const express = require('express');
const MealCount = require('../models/MealCount');
const { requireAuth } = require('../middleware/auth');
const { todayStr } = require('../utils/dayRange');
const { BUCKETS, bucketKey, enumerateBucketKeys } = require('../utils/bucketDates');

const router = express.Router();

const DEFAULT_COUNTERS = [
  { key: 'main', label: 'Main Dining Hall' },
  { key: 'south', label: 'South Hall' },
  { key: 'river', label: 'River Campus' },
  { key: 'takeaway', label: 'Take-away Counter' }
];

// GET /api/meals?station=&shift=&date= — per-counter totals, plus a per-dish breakdown
router.get('/', requireAuth, async (req, res) => {
  const { station, shift, date = todayStr() } = req.query;
  if (!station || !shift) return res.status(400).json({ error: 'station and shift query params are required' });

  const rows = await MealCount.find({ station, shift, date });
  const counters = DEFAULT_COUNTERS.map(({ key, label }) => {
    const counterRows = rows.filter((r) => r.key === key);
    const byDish = {};
    for (const r of counterRows) byDish[r.dish] = (byDish[r.dish] || 0) + r.count;
    const dishes = Object.entries(byDish)
      .filter(([, count]) => count > 0)
      .map(([dish, count]) => ({ dish, count }))
      .sort((a, b) => b.count - a.count);
    return { key, label, count: counterRows.reduce((a, r) => a + r.count, 0), dishes };
  });
  res.json(counters);
});

// PATCH /api/meals/:key  { station, shift, date, dish, amount } — mirrors bumpMeal()
router.patch('/:key', requireAuth, async (req, res) => {
  const { key } = req.params;
  const { station, shift, date = todayStr(), dish, amount } = req.body;
  if (!station || !shift || !dish || amount == null) {
    return res.status(400).json({ error: 'station, shift, dish, amount are required' });
  }

  const preset = DEFAULT_COUNTERS.find((c) => c.key === key);
  const label = preset ? preset.label : key;

  const counter = await MealCount.findOneAndUpdate(
    { station, shift, date, key, dish },
    { $setOnInsert: { label }, $inc: { count: Number(amount) } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  if (counter.count < 0) {
    counter.count = 0;
    await counter.save();
  }
  res.json(counter);
});

// GET /api/meals/history?station=&shift=&key=&from=&to=&bucket=day|month|year
// Per-dish totals for one counter, for the history popup opened from the Meals Served screen.
router.get('/history', requireAuth, async (req, res) => {
  const { station, shift, key, from, to, bucket = 'month' } = req.query;
  if (!station || !shift || !key || !from || !to) {
    return res.status(400).json({ error: 'station, shift, key, from, and to query params are required' });
  }
  if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });
  if (from > to) return res.status(400).json({ error: 'from must not be after to' });

  const rows = await MealCount.find({ station, shift, key, date: { $gte: from, $lte: to } });

  const byDish = {};
  for (const r of rows) {
    const dish = r.dish || 'Unspecified';
    const bKey = bucketKey(r.date, bucket);
    if (!byDish[dish]) byDish[dish] = {};
    byDish[dish][bKey] = (byDish[dish][bKey] || 0) + r.count;
  }

  const keys = enumerateBucketKeys(from, to, bucket);
  const result = Object.entries(byDish)
    .map(([dish, totals]) => ({ dish, series: keys.map((k) => ({ period: k, total: totals[k] || 0 })) }))
    .sort((a, b) => a.dish.localeCompare(b.dish));

  res.json(result);
});

module.exports = router;
