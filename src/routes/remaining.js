const express = require('express');
const ProductionLog = require('../models/ProductionLog');
const { requireAuth, requireRole } = require('../middleware/auth');
const { BUCKETS, bucketKey, enumerateBucketKeys } = require('../utils/bucketDates');

const router = express.Router();

// GET /api/remaining/history?station=&shift=&from=&to=&bucket=day|month|year
// No more manual remaining-food entry -- this reports produced quantity (from
// Production Log) per counter+dish, bucketed by period. A period with no
// production for a counter+dish comes back as null, distinct from a real 0.
router.get('/history', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, shift, from, to, bucket = 'month' } = req.query;
  if (!station || !shift || !from || !to) return res.status(400).json({ error: 'station, shift, from, and to query params are required' });
  if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });
  if (from > to) return res.status(400).json({ error: 'from must not be after to' });

  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T23:59:59.999Z`);

  const producedLogs = await ProductionLog.find({ station, shift, createdAt: { $gte: start, $lte: end } });

  const byKey = {}; // `${counter}::${dish}` -> { counter, dish, unit, byDay }
  for (const p of producedLogs) {
    const counter = p.counter || '';
    const key = `${counter}::${p.dish}`;
    if (!byKey[key]) byKey[key] = { counter, dish: p.dish, unit: p.unit, byDay: {} };
    const dateStr = p.createdAt.toISOString().slice(0, 10);
    byKey[key].byDay[dateStr] = (byKey[key].byDay[dateStr] || 0) + p.qty;
  }

  const keys = enumerateBucketKeys(from, to, bucket);
  const result = Object.values(byKey)
    .map(({ counter, dish, unit, byDay }) => {
      const bucketed = {};
      for (const [dateStr, qty] of Object.entries(byDay)) {
        const bKey = bucketKey(dateStr, bucket);
        bucketed[bKey] = (bucketed[bKey] || 0) + qty;
      }
      return {
        counter,
        dish,
        unit,
        series: keys.map((period) => ({ period, total: bucketed[period] != null ? Math.round(bucketed[period] * 100) / 100 : null }))
      };
    })
    .sort((a, b) => a.dish.localeCompare(b.dish) || a.counter.localeCompare(b.counter));

  res.json(result);
});

module.exports = router;
