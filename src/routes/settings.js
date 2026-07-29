const express = require('express');
const Settings = require('../models/Settings');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const MEALS = ['Breakfast', 'Lunch', 'Dinner'];
const VALID_TYPES = ['dishes', 'sections', 'routes'];
const MEAL_SCOPED_TYPES = ['dishes', 'sections'];

const DEFAULT_DISHES = ['Rice', 'Dal', 'Roti', 'Sabzi', 'Curd'];
const DEFAULT_SECTIONS = ['Grains', 'Curries', 'Breads', 'Salads', 'Desserts'];

const DEFAULTS = {
  dishes: { Breakfast: [...DEFAULT_DISHES], Lunch: [...DEFAULT_DISHES], Dinner: [...DEFAULT_DISHES] },
  sections: { Breakfast: [...DEFAULT_SECTIONS], Lunch: [...DEFAULT_SECTIONS], Dinner: [...DEFAULT_SECTIONS] },
  routes: ['Main Dining Hall', 'South Hall', 'River Campus', 'Take-away Counter']
};

function isEmptyMealMap(v) {
  return !v || MEALS.every((m) => !Array.isArray(v[m]) || v[m].length === 0);
}

// Older docs stored dishes/sections as one flat array shared across meals.
// Migrate in place by copying that list into every meal so nothing disappears.
function migrateLegacyShape(doc, type) {
  const raw = doc[type];
  if (Array.isArray(raw)) {
    const migrated = {};
    for (const m of MEALS) migrated[m] = raw.slice();
    doc[type] = migrated;
    doc.markModified(type);
    return true;
  }
  return false;
}

// Global settings doc is a singleton — there's only ever one, shared across the kitchen.
async function getOrSeedSettings() {
  let settings = await Settings.findOne();
  if (!settings) return Settings.create(DEFAULTS);

  let changed = false;
  for (const type of MEAL_SCOPED_TYPES) {
    if (migrateLegacyShape(settings, type)) changed = true;
  }

  const seed = {};
  for (const type of MEAL_SCOPED_TYPES) {
    if (isEmptyMealMap(settings[type])) seed[type] = DEFAULTS[type];
  }
  if (!settings.routes || !settings.routes.length) seed.routes = DEFAULTS.routes;

  if (Object.keys(seed).length) {
    Object.assign(settings, seed);
    changed = true;
  }
  if (changed) await settings.save();
  return settings;
}

function getList(settings, type, meal) {
  return MEAL_SCOPED_TYPES.includes(type) ? settings[type][meal] : settings[type];
}

// GET /api/settings/lists — seeds sensible defaults on first read if empty
router.get('/lists', requireAuth, async (req, res) => {
  const settings = await getOrSeedSettings();
  res.json({ dishes: settings.dishes, sections: settings.sections, routes: settings.routes });
});

// POST /api/settings/lists/:type  { value, meal? } — push, skipping case-insensitive duplicates
// meal is required for dishes/sections (Breakfast/Lunch/Dinner), ignored for routes
router.post('/lists/:type', requireAuth, async (req, res) => {
  const { type } = req.params;
  const { value, meal } = req.body;
  if (!VALID_TYPES.includes(type)) {
    return res.status(400).json({ error: `type must be one of ${VALID_TYPES.join(', ')}` });
  }
  if (!value || typeof value !== 'string' || !value.trim()) {
    return res.status(400).json({ error: 'value is required' });
  }
  if (MEAL_SCOPED_TYPES.includes(type) && !MEALS.includes(meal)) {
    return res.status(400).json({ error: `meal must be one of ${MEALS.join(', ')}` });
  }

  const settings = await getOrSeedSettings();
  const trimmed = value.trim();
  const list = getList(settings, type, meal);
  const exists = list.some((v) => v.toLowerCase() === trimmed.toLowerCase());
  if (!exists) {
    list.push(trimmed);
    if (MEAL_SCOPED_TYPES.includes(type)) settings.markModified(type);
    await settings.save();
  }
  res.status(201).json({ [type]: settings[type] });
});

// PATCH /api/settings/lists/:type/:value  { value: newValue, meal? } — rename in place
router.patch('/lists/:type/:value', requireAuth, async (req, res) => {
  const { type, value } = req.params;
  const { value: newValue, meal } = req.body;
  if (!VALID_TYPES.includes(type)) {
    return res.status(400).json({ error: `type must be one of ${VALID_TYPES.join(', ')}` });
  }
  if (!newValue || typeof newValue !== 'string' || !newValue.trim()) {
    return res.status(400).json({ error: 'value is required' });
  }
  if (MEAL_SCOPED_TYPES.includes(type) && !MEALS.includes(meal)) {
    return res.status(400).json({ error: `meal must be one of ${MEALS.join(', ')}` });
  }

  const settings = await getOrSeedSettings();
  const trimmed = newValue.trim();
  const list = getList(settings, type, meal);
  const idx = list.findIndex((v) => v.toLowerCase() === value.toLowerCase());
  if (idx === -1) return res.status(404).json({ error: `${value} not found` });

  const dupe = list.some((v, i) => i !== idx && v.toLowerCase() === trimmed.toLowerCase());
  if (dupe) return res.status(409).json({ error: `${trimmed} already exists` });

  list[idx] = trimmed;
  if (MEAL_SCOPED_TYPES.includes(type)) settings.markModified(type);
  await settings.save();
  res.json({ [type]: settings[type] });
});

// DELETE /api/settings/lists/:type/:value?meal=Breakfast — remove case-insensitively
router.delete('/lists/:type/:value', requireAuth, async (req, res) => {
  const { type, value } = req.params;
  const { meal } = req.query;
  if (!VALID_TYPES.includes(type)) {
    return res.status(400).json({ error: `type must be one of ${VALID_TYPES.join(', ')}` });
  }
  if (MEAL_SCOPED_TYPES.includes(type) && !MEALS.includes(meal)) {
    return res.status(400).json({ error: `meal must be one of ${MEALS.join(', ')}` });
  }

  const settings = await getOrSeedSettings();
  if (MEAL_SCOPED_TYPES.includes(type)) {
    settings[type][meal] = settings[type][meal].filter((v) => v.toLowerCase() !== value.toLowerCase());
    settings.markModified(type);
  } else {
    settings[type] = settings[type].filter((v) => v.toLowerCase() !== value.toLowerCase());
  }
  await settings.save();
  res.json({ [type]: settings[type] });
});

module.exports = router;
