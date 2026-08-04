const express = require('express');
const ProductionLog = require('../models/ProductionLog');
const CookingItem = require('../models/CookingItem');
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

// POST /api/production  { station, shift, dish, meal, section, counter, qty, unit, status, cook, vols }
router.post('/', requireAuth, async (req, res) => {
  const { station, shift, dish, meal, section, counter = '', qty, unit, status, cook = '', vols = 0 } = req.body;
  if (!station || !shift || !dish || !meal || !section || !qty || !unit || !status) {
    return res.status(400).json({ error: 'station, shift, dish, meal, section, qty, unit, status are required' });
  }

  const log = await ProductionLog.create({
    station, shift, dish, meal, section, counter, qty, unit, status, cook, vols, loggedBy: req.user.id
  });

  // Mirror the frontend's saveProduction: upsert the matching cooking-status board entry.
  const cookingItem = await CookingItem.findOneAndUpdate(
    { station, shift, dish, meal, counter },
    { $set: { section, qty, unit, status } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  res.status(201).json({ log, cookingItem });
});

// POST /api/production/batch  { station, shift, entries: [{ dish, meal, section, counter, qty, unit, status, cook, vols }, ...] }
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
    section: entry.section,
    counter: entry.counter || '',
    qty: entry.qty,
    unit: entry.unit,
    status: entry.status,
    cook: entry.cook || '',
    vols: entry.vols || 0,
    loggedBy: req.user.id
  }));

  const logs = await ProductionLog.insertMany(docs);

  // Mirror each entry onto the cooking-status board, same as the singular POST / route.
  await Promise.all(entries.map((entry) => CookingItem.findOneAndUpdate(
    { station, shift, dish: entry.dish, meal: entry.meal, counter: entry.counter || '' },
    { $set: { section: entry.section, qty: entry.qty, unit: entry.unit, status: entry.status } },
    { upsert: true, setDefaultsOnInsert: true }
  )));

  res.status(201).json(logs);
});

module.exports = router;
