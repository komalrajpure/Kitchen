const express = require('express');
const Checklist = require('../models/Checklist');
const { requireAuth } = require('../middleware/auth');
const { todayStr } = require('../utils/dayRange');

const router = express.Router();

const DEFAULT_ITEMS = {
  hygiene: [
    'Cold storage temp log (≤4°C)',
    'Handwash & glove check — all stations',
    'Floor & drain sanitation',
    'Water potability test',
    'Waste segregation bins cleared',
    'Pest control zone inspection'
  ].map(t => ({ t, done: false })),
  closing: [
    'Reconcile meals produced vs served',
    'Log fuel / water / power readings',
    'Record remaining food & recovery',
    'Update stock ledger (issues + returns)',
    'Deep-clean vessels & lock cold storage',
    'Sign-off by shift in-charge'
  ].map(t => ({ t, done: false }))
};

function checkTypeAccess(req, res, type) {
  if (!['hygiene', 'closing'].includes(type)) {
    res.status(404).json({ error: 'Unknown checklist type' });
    return false;
  }
  // Matches the frontend's TASKS role gating: closing is incharge-only, hygiene is cook+incharge.
  if (type === 'closing' && req.user.role !== 'incharge') {
    res.status(403).json({ error: 'Requires role: incharge' });
    return false;
  }
  return true;
}

// GET /api/checklists/:type?station=&date=  — creates the day's checklist on first access
router.get('/:type', requireAuth, async (req, res) => {
  const { type } = req.params;
  if (!checkTypeAccess(req, res, type)) return;

  const { station, date = todayStr() } = req.query;
  if (!station) return res.status(400).json({ error: 'station query param is required' });

  const checklist = await Checklist.findOneAndUpdate(
    { station, type, date },
    { $setOnInsert: { items: DEFAULT_ITEMS[type] } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  res.json(checklist);
});

// PATCH /api/checklists/:type/:date/:idx — toggle one item  { station }
router.patch('/:type/:date/:idx', requireAuth, async (req, res) => {
  const { type, date, idx } = req.params;
  if (!checkTypeAccess(req, res, type)) return;

  const { station } = req.body;
  if (!station) return res.status(400).json({ error: 'station is required' });

  const checklist = await Checklist.findOne({ station, type, date });
  if (!checklist) return res.status(404).json({ error: 'Checklist not found for that date' });

  const i = Number(idx);
  if (!checklist.items[i]) return res.status(400).json({ error: 'Item index out of range' });

  checklist.items[i].done = !checklist.items[i].done;
  checklist.items[i].doneBy = checklist.items[i].done ? req.user.name : '';
  await checklist.save();
  res.json(checklist);
});

// POST /api/checklists/closing/:date/submit  { station }
router.post('/closing/:date/submit', requireAuth, async (req, res) => {
  if (!checkTypeAccess(req, res, 'closing')) return;

  const { date } = req.params;
  const { station } = req.body;
  if (!station) return res.status(400).json({ error: 'station is required' });

  const checklist = await Checklist.findOne({ station, type: 'closing', date });
  if (!checklist) return res.status(404).json({ error: 'Checklist not found for that date' });
  if (!checklist.items.every(i => i.done)) {
    return res.status(400).json({ error: 'Tick every item before submitting' });
  }

  checklist.submitted = true;
  checklist.submittedAt = new Date();
  checklist.submittedBy = req.user.id;
  await checklist.save();
  res.json(checklist);
});

module.exports = router;
