const express = require('express');
const ProductionLog = require('../models/ProductionLog');
const MealCount = require('../models/MealCount');
const { requireAuth, requireRole } = require('../middleware/auth');
const { BUCKETS, bucketKey, enumerateBucketKeys } = require('../utils/bucketDates');

const router = express.Router();

// GET /api/remaining/history?station=&shift=&from=&to=&bucket=day|month|year
// No more manual remaining-food entry — this reports produced quantity (from
// Production Log) alongside servings count (from Meals Served) per counter+dish,
// bucketed by period. The two aren't the same unit (kg/L/pcs vs. headcount), so
// they're shown side by side rather than subtracted. A period with no activity
// for a counter+dish comes back as null, distinct from a real 0.
router.get('/history', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, shift, from, to, bucket = 'month' } = req.query;
  if (!station || !shift || !from || !to) return res.status(400).json({ error: 'station, shift, from, and to query params are required' });
  if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });
  if (from > to) return res.status(400).json({ error: 'from must not be after to' });

  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T23:59:59.999Z`);

  const producedLogs = await ProductionLog.find({ station, shift, createdAt: { $gte: start, $lte: end } });
  const servedRows = await MealCount.find({ station, shift, date: { $gte: from, $lte: to } });

  const byKey = {}; // `${counter}::${dish}` -> { counter, dish, unit, producedByDay, servedByDay }
  const entryFor = (counter, dish) => {
    const key = `${counter}::${dish}`;
    if (!byKey[key]) byKey[key] = { counter, dish, unit: null, producedByDay: {}, servedByDay: {} };
    return byKey[key];
  };

  for (const p of producedLogs) {
    const entry = entryFor(p.counter || '', p.dish);
    entry.unit = p.unit;
    const dateStr = p.createdAt.toISOString().slice(0, 10);
    entry.producedByDay[dateStr] = (entry.producedByDay[dateStr] || 0) + p.qty;
  }
  for (const r of servedRows) {
    const entry = entryFor(r.key, r.dish);
    entry.servedByDay[r.date] = (entry.servedByDay[r.date] || 0) + r.count;
  }

  const keys = enumerateBucketKeys(from, to, bucket);
  const bucketDaily = (byDay) => {
    const bucketed = {};
    for (const [dateStr, val] of Object.entries(byDay)) {
      const bKey = bucketKey(dateStr, bucket);
      bucketed[bKey] = (bucketed[bKey] || 0) + val;
    }
    return keys.map((k) => (bucketed[k] != null ? Math.round(bucketed[k] * 100) / 100 : null));
  };

  const result = Object.values(byKey)
    .map(({ counter, dish, unit, producedByDay, servedByDay }) => {
      const produced = bucketDaily(producedByDay);
      const served = bucketDaily(servedByDay);
      return {
        counter,
        dish,
        unit,
        series: keys.map((period, i) => ({ period, produced: produced[i], served: served[i] }))
      };
    })
    .sort((a, b) => a.dish.localeCompare(b.dish) || a.counter.localeCompare(b.counter));

  res.json(result);
});

module.exports = router;
