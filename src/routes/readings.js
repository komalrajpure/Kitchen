const express = require('express');
const MeterReading = require('../models/MeterReading');
const { requireAuth, requireRole } = require('../middleware/auth');
const { todayStr } = require('../utils/dayRange');
const { BUCKETS, enumerateBucketKeys, bucketEndDate } = require('../utils/bucketDates');

const router = express.Router();
const TYPES = ['lpg', 'water', 'power'];

// Meter readings are cumulative (like an odometer), so a period's total is the
// difference between the last reading on/before its end and the last reading
// on/before the previous period's end. Before the very first reading ever
// logged, the meter is treated as having started at 0, so that first reading
// shows up as that period's total instead of being blank for lack of a prior.
function bucketize(readings, from, to, bucket) {
  if (!readings.length) return [];

  const keys = enumerateBucketKeys(from, to, bucket);
  const before = readings.filter((r) => r.date < from);
  let prevBoundaryValue = before.length ? before[before.length - 1].value : 0;

  return keys.map((key) => {
    const end = bucketEndDate(key, bucket, to);
    const upTo = readings.filter((r) => r.date <= end);
    const boundaryValue = upTo.length ? upTo[upTo.length - 1].value : null;
    const total = boundaryValue != null
      ? Math.round((boundaryValue - prevBoundaryValue) * 100) / 100
      : null;
    if (boundaryValue != null) prevBoundaryValue = boundaryValue;
    return { period: key, total };
  });
}

// GET /api/readings?station=&date= — incharge only, matches the Readings screen
router.get('/', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, date = todayStr() } = req.query;
  if (!station) return res.status(400).json({ error: 'station query param is required' });

  const monthStart = `${date.slice(0, 7)}-01`;
  const result = {};
  for (const type of TYPES) {
    const current = await MeterReading.findOne({ station, type, date });
    const previous = await MeterReading.findOne({ station, type, date: { $lt: date } }).sort({ date: -1 });
    const filledThisMonth = await MeterReading.exists({ station, type, date: { $gte: monthStart, $lte: date } });
    result[type] = {
      value: current ? current.value : null,
      prev: previous ? previous.value : null,
      filledThisMonth: !!filledThisMonth
    };
  }
  res.json(result);
});

// POST /api/readings  { station, date, type, value } — mirrors kpSave()
router.post('/', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, date = todayStr(), type, value } = req.body;
  if (!station || !type || value == null) return res.status(400).json({ error: 'station, type, value are required' });
  if (!TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${TYPES.join(', ')}` });

  const reading = await MeterReading.findOneAndUpdate(
    { station, type, date },
    { $set: { value, recordedBy: req.user.id } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  res.status(201).json(reading);
});

// GET /api/readings/history?station=&from=&to=&bucket=day|month|year
// Returns period totals per meter type, for the History chart on the Readings screen.
router.get('/history', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, from, to, bucket = 'month' } = req.query;
  if (!station || !from || !to) return res.status(400).json({ error: 'station, from, and to query params are required' });
  if (!BUCKETS.includes(bucket)) return res.status(400).json({ error: `bucket must be one of ${BUCKETS.join(', ')}` });
  if (from > to) return res.status(400).json({ error: 'from must not be after to' });

  const result = {};
  for (const type of TYPES) {
    const readings = await MeterReading.find({ station, type, date: { $lte: to } }).sort({ date: 1 });
    result[type] = bucketize(readings, from, to, bucket);
  }
  res.json(result);
});

// GET /api/readings/entries?station=&type=&from=&to= — raw entries for the Manage Entries list (edit/delete)
router.get('/entries', requireAuth, requireRole('incharge'), async (req, res) => {
  const { station, type, from, to } = req.query;
  if (!station || !type) return res.status(400).json({ error: 'station and type query params are required' });
  if (!TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${TYPES.join(', ')}` });

  const query = { station, type };
  if (from || to) {
    query.date = {};
    if (from) query.date.$gte = from;
    if (to) query.date.$lte = to;
  }
  const entries = await MeterReading.find(query).sort({ date: -1 }).limit(200);
  res.json(entries);
});

// PATCH /api/readings/:id  { date?, value? } — correct a previously logged entry
router.patch('/:id', requireAuth, requireRole('incharge'), async (req, res) => {
  try {
    const { date, value } = req.body;
    if (date == null && value == null) return res.status(400).json({ error: 'date or value is required' });

    const reading = await MeterReading.findById(req.params.id);
    if (!reading) return res.status(404).json({ error: 'Reading not found' });

    if (date != null && date !== reading.date) {
      const clash = await MeterReading.findOne({ station: reading.station, type: reading.type, date });
      if (clash) return res.status(409).json({ error: `A reading for ${date} already exists` });
      reading.date = date;
    }
    if (value != null) reading.value = value;
    await reading.save();
    res.json(reading);
  } catch (err) {
    if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid reading id' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/readings/:id
router.delete('/:id', requireAuth, requireRole('incharge'), async (req, res) => {
  try {
    const reading = await MeterReading.findByIdAndDelete(req.params.id);
    if (!reading) return res.status(404).json({ error: 'Reading not found' });
    res.json({ ok: true });
  } catch (err) {
    if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid reading id' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
