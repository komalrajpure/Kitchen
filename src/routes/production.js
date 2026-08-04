const express = require('express');
const ProductionLog = require('../models/ProductionLog');
const { requireAuth } = require('../middleware/auth');
const { dayRange, todayStr } = require('../utils/dayRange');

const router = express.Router();

// GET /api/production?station=&shift=&date=
router.get('/', requireAuth, async (req, res) => {
  const { station, shift, date = todayStr() } = req.query;
  if (!station || !shift) return res.status(400).json({ error: 'station and shift query params are required' });

  const { start, end } = dayRange(date);
  const logs = await ProductionLog.find({ station, shift, createdAt: { $gte: start, $lte: end } })
    .sort({ createdAt: -1 });
  res.json(logs);
});

// POST /api/production  { station, shift, dish, meal, section, counter, qty, unit, cook, vols }
router.post('/', requireAuth, async (req, res) => {
  const { station, shift, dish, meal, section = '', counter = '', qty, unit, cook = '', vols = 0 } = req.body;
  if (!station || !shift || !dish || !meal || !qty || !unit) {
    return res.status(400).json({ error: 'station, shift, dish, meal, qty, unit are required' });
  }

  const log = await ProductionLog.create({
    station, shift, dish, meal, section, counter, qty, unit, cook, vols, loggedBy: req.user.id
  });

  res.status(201).json(log);
});

// POST /api/production/batch  { station, shift, entries: [{ dish, meal, section, counter, qty, unit, cook, vols }, ...] }
router.post('/batch', requireAuth, async (req, res) => {
  const { station, shift, entries } = req.body;
  if (!station || !shift || !Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'station, shift, and a non-empty entries array are required' });
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry || !entry.dish || !(entry.qty > 0)) {
      return res.status(400).json({ error: `entries[${i}] must have a dish and qty > 0` });
    }
  }

  const docs = entries.map((entry) => ({
    station,
    shift,
    dish: entry.dish,
    meal: entry.meal,
    section: entry.section || '',
    counter: entry.counter || '',
    qty: entry.qty,
    unit: entry.unit,
    cook: entry.cook || '',
    vols: entry.vols || 0,
    loggedBy: req.user.id
  }));

  const logs = await ProductionLog.insertMany(docs);
  res.status(201).json(logs);
});

// PATCH /api/production/:id  { qty?, unit?, cook?, vols? } — correct a previously logged entry
router.patch('/:id', requireAuth, async (req, res) => {
  try {
    const { qty, unit, cook, vols } = req.body;
    if (qty == null && unit == null && cook == null && vols == null) {
      return res.status(400).json({ error: 'qty, unit, cook, or vols is required' });
    }

    const log = await ProductionLog.findById(req.params.id);
    if (!log) return res.status(404).json({ error: 'Production log entry not found' });

    if (qty != null) log.qty = qty;
    if (unit != null) log.unit = unit;
    if (cook != null) log.cook = cook;
    if (vols != null) log.vols = vols;
    await log.save();
    res.json(log);
  } catch (err) {
    if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid entry id' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/production/:id
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const log = await ProductionLog.findByIdAndDelete(req.params.id);
    if (!log) return res.status(404).json({ error: 'Production log entry not found' });
    res.json({ ok: true });
  } catch (err) {
    if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid entry id' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
