const express = require('express');
const Settings = require('../models/Settings');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const MEALS = ['Breakfast', 'Lunch', 'Dinner'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const VALID_TYPES = ['routes'];

const DEFAULT_DISHES = ['Rice', 'Dal', 'Roti', 'Sabzi', 'Curd'];

// On rollout, every day starts with every default dish selected for every
// meal, so Production Log's "today's menu" isn't suddenly empty until
// someone customizes the weekly menu.
function defaultMealMenu() {
  const selected = {};
  for (const d of DAYS) selected[d] = [...DEFAULT_DISHES];
  return { fixed: [], pool: [...DEFAULT_DISHES], selected };
}

const DEFAULTS = {
  weeklyMenu: { Breakfast: defaultMealMenu(), Lunch: defaultMealMenu(), Dinner: defaultMealMenu() },
  routes: ['Main Dining Hall', 'South Hall', 'River Campus', 'Take-away Counter']
};

function isEmptyWeeklyMenu(v) {
  return !v || MEALS.every((m) => !v[m] || (!v[m].fixed?.length && !v[m].pool?.length));
}

// Global settings doc is a singleton — there's only ever one, shared across the kitchen.
async function getOrSeedSettings() {
  let settings = await Settings.findOne();
  if (!settings) return Settings.create(DEFAULTS);

  const seed = {};
  if (isEmptyWeeklyMenu(settings.weeklyMenu)) seed.weeklyMenu = DEFAULTS.weeklyMenu;
  if (!settings.routes || !settings.routes.length) seed.routes = DEFAULTS.routes;

  if (Object.keys(seed).length) {
    Object.assign(settings, seed);
    await settings.save();
  }
  return settings;
}

function requireMeal(req, res) {
  const { meal } = req.params;
  if (!MEALS.includes(meal)) {
    res.status(400).json({ error: `meal must be one of ${MEALS.join(', ')}` });
    return null;
  }
  return meal;
}

// GET /api/settings/lists — seeds sensible defaults on first read if empty
router.get('/lists', requireAuth, async (req, res) => {
  const settings = await getOrSeedSettings();
  res.json({ weeklyMenu: settings.weeklyMenu, routes: settings.routes });
});

// POST /api/settings/weekly-menu/:meal/fixed  { value } — dish always served every day
router.post('/weekly-menu/:meal/fixed', requireAuth, async (req, res) => {
  const meal = requireMeal(req, res); if (!meal) return;
  const { value } = req.body;
  if (!value || typeof value !== 'string' || !value.trim()) {
    return res.status(400).json({ error: 'value is required' });
  }

  const settings = await getOrSeedSettings();
  const trimmed = value.trim();
  const list = settings.weeklyMenu[meal].fixed;
  if (!list.some((v) => v.toLowerCase() === trimmed.toLowerCase())) {
    list.push(trimmed);
    settings.markModified('weeklyMenu');
    await settings.save();
  }
  res.status(201).json({ weeklyMenu: settings.weeklyMenu });
});

// DELETE /api/settings/weekly-menu/:meal/fixed/:value
router.delete('/weekly-menu/:meal/fixed/:value', requireAuth, async (req, res) => {
  const meal = requireMeal(req, res); if (!meal) return;
  const { value } = req.params;

  const settings = await getOrSeedSettings();
  const menu = settings.weeklyMenu[meal];
  menu.fixed = menu.fixed.filter((v) => v.toLowerCase() !== value.toLowerCase());
  settings.markModified('weeklyMenu');
  await settings.save();
  res.json({ weeklyMenu: settings.weeklyMenu });
});

// POST /api/settings/weekly-menu/:meal/pool  { value } — a selectable option, not yet assigned to any day
router.post('/weekly-menu/:meal/pool', requireAuth, async (req, res) => {
  const meal = requireMeal(req, res); if (!meal) return;
  const { value } = req.body;
  if (!value || typeof value !== 'string' || !value.trim()) {
    return res.status(400).json({ error: 'value is required' });
  }

  const settings = await getOrSeedSettings();
  const trimmed = value.trim();
  const list = settings.weeklyMenu[meal].pool;
  if (!list.some((v) => v.toLowerCase() === trimmed.toLowerCase())) {
    list.push(trimmed);
    settings.markModified('weeklyMenu');
    await settings.save();
  }
  res.status(201).json({ weeklyMenu: settings.weeklyMenu });
});

// DELETE /api/settings/weekly-menu/:meal/pool/:value — also drops it from every day's selection
router.delete('/weekly-menu/:meal/pool/:value', requireAuth, async (req, res) => {
  const meal = requireMeal(req, res); if (!meal) return;
  const { value } = req.params;
  const lower = value.toLowerCase();

  const settings = await getOrSeedSettings();
  const menu = settings.weeklyMenu[meal];
  menu.pool = menu.pool.filter((v) => v.toLowerCase() !== lower);
  for (const d of DAYS) menu.selected[d] = menu.selected[d].filter((v) => v.toLowerCase() !== lower);
  settings.markModified('weeklyMenu');
  await settings.save();
  res.json({ weeklyMenu: settings.weeklyMenu });
});

// PATCH /api/settings/weekly-menu/:meal/selected/:day  { value, on } — toggle a pool dish on/off for one day
router.patch('/weekly-menu/:meal/selected/:day', requireAuth, async (req, res) => {
  const meal = requireMeal(req, res); if (!meal) return;
  const { day } = req.params;
  const { value, on } = req.body;
  if (!DAYS.includes(day)) return res.status(400).json({ error: `day must be one of ${DAYS.join(', ')}` });
  if (!value || typeof value !== 'string') return res.status(400).json({ error: 'value is required' });

  const settings = await getOrSeedSettings();
  const menu = settings.weeklyMenu[meal];
  const already = menu.selected[day].some((v) => v.toLowerCase() === value.toLowerCase());
  if (on && !already) menu.selected[day].push(value);
  else if (!on && already) menu.selected[day] = menu.selected[day].filter((v) => v.toLowerCase() !== value.toLowerCase());
  settings.markModified('weeklyMenu');
  await settings.save();
  res.json({ weeklyMenu: settings.weeklyMenu });
});

// POST /api/settings/lists/:type  { value } — routes only (dishes now live under /weekly-menu)
router.post('/lists/:type', requireAuth, async (req, res) => {
  const { type } = req.params;
  const { value } = req.body;
  if (!VALID_TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${VALID_TYPES.join(', ')}` });
  if (!value || typeof value !== 'string' || !value.trim()) return res.status(400).json({ error: 'value is required' });

  const settings = await getOrSeedSettings();
  const trimmed = value.trim();
  const exists = settings[type].some((v) => v.toLowerCase() === trimmed.toLowerCase());
  if (!exists) {
    settings[type].push(trimmed);
    await settings.save();
  }
  res.status(201).json({ [type]: settings[type] });
});

// PATCH /api/settings/lists/:type/:value  { value: newValue } — rename in place, routes only
router.patch('/lists/:type/:value', requireAuth, async (req, res) => {
  const { type, value } = req.params;
  const { value: newValue } = req.body;
  if (!VALID_TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${VALID_TYPES.join(', ')}` });
  if (!newValue || typeof newValue !== 'string' || !newValue.trim()) return res.status(400).json({ error: 'value is required' });

  const settings = await getOrSeedSettings();
  const trimmed = newValue.trim();
  const list = settings[type];
  const idx = list.findIndex((v) => v.toLowerCase() === value.toLowerCase());
  if (idx === -1) return res.status(404).json({ error: `${value} not found` });

  const dupe = list.some((v, i) => i !== idx && v.toLowerCase() === trimmed.toLowerCase());
  if (dupe) return res.status(409).json({ error: `${trimmed} already exists` });

  list[idx] = trimmed;
  await settings.save();
  res.json({ [type]: settings[type] });
});

// DELETE /api/settings/lists/:type/:value — routes only
router.delete('/lists/:type/:value', requireAuth, async (req, res) => {
  const { type, value } = req.params;
  if (!VALID_TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${VALID_TYPES.join(', ')}` });

  const settings = await getOrSeedSettings();
  settings[type] = settings[type].filter((v) => v.toLowerCase() !== value.toLowerCase());
  await settings.save();
  res.json({ [type]: settings[type] });
});

module.exports = router;
