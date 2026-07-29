const express = require('express');
const mongoose = require('mongoose');
const RawMaterial = require('../models/RawMaterial');
const StockTransaction = require('../models/StockTransaction');
const { requireAuth, requireRole } = require('../middleware/auth');
const { dayRange } = require('../utils/dayRange');

const router = express.Router();

const UNITS = ['kg', 'L', 'pcs'];
const TX_TYPES = ['donation', 'consumption'];

function normalizeThreshold(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

// GET /api/inventory/materials — all materials, sorted by name asc
router.get('/materials', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const materials = await RawMaterial.find().sort({ name: 1 });
  res.json(materials);
});

// POST /api/inventory/materials  { name, unit, lowStockThreshold } — mirrors addMaterial()
router.post('/materials', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { name, unit } = req.body;
  if (!name || typeof name !== 'string' || !name.trim() || !UNITS.includes(unit)) {
    return res.status(400).json({ error: `name is required and unit must be one of ${UNITS.join(', ')}` });
  }

  const trimmed = name.trim();
  const existing = await RawMaterial.findOne({ name: trimmed }).collation({ locale: 'en', strength: 2 });
  if (existing) return res.status(409).json({ error: `${trimmed} already exists` });

  const material = await RawMaterial.create({
    name: trimmed,
    unit,
    lowStockThreshold: normalizeThreshold(req.body.lowStockThreshold),
    currentStock: 0
  });
  res.status(201).json(material);
});

// PATCH /api/inventory/materials/:id  { name, unit, lowStockThreshold } — mirrors saveEditMaterial()
router.patch('/materials/:id', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { id } = req.params;
  const { name, unit } = req.body;
  if (!name || typeof name !== 'string' || !name.trim() || !UNITS.includes(unit)) {
    return res.status(400).json({ error: `name is required and unit must be one of ${UNITS.join(', ')}` });
  }

  const material = await RawMaterial.findById(id);
  if (!material) return res.status(404).json({ error: 'Material not found' });

  const trimmed = name.trim();
  const dupe = await RawMaterial.findOne({ _id: { $ne: id }, name: trimmed }).collation({ locale: 'en', strength: 2 });
  if (dupe) return res.status(409).json({ error: `${trimmed} already exists` });

  material.name = trimmed;
  material.unit = unit;
  material.lowStockThreshold = normalizeThreshold(req.body.lowStockThreshold);
  await material.save();
  res.json(material);
});

// DELETE /api/inventory/materials/:id — mirrors deleteMaterial()
router.delete('/materials/:id', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { id } = req.params;
  const material = await RawMaterial.findById(id);
  if (!material) return res.status(404).json({ error: 'Material not found' });

  if (material.currentStock !== 0) {
    return res.status(409).json({
      error: `Cannot delete ${material.name} — it still has ${material.currentStock} ${material.unit} in stock. Log it as consumed first.`
    });
  }

  await material.deleteOne();
  res.json({ ok: true });
});

// POST /api/inventory/transactions  { material, type, qty, donorName, note } — mirrors saveDonation()
router.post('/transactions', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { material: materialId, type, qty, donorName, note } = req.body;

  if (!TX_TYPES.includes(type)) {
    return res.status(400).json({ error: `type must be one of ${TX_TYPES.join(', ')}` });
  }
  const qtyNum = Number(qty);
  if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
    return res.status(400).json({ error: 'qty must be a number greater than 0' });
  }

  const material = await RawMaterial.findById(materialId);
  if (!material) return res.status(404).json({ error: 'Material not found' });

  if (type === 'donation') {
    material.currentStock += qtyNum;
  } else {
    if (material.currentStock < qtyNum) return res.status(400).json({ error: 'Not enough stock' });
    material.currentStock -= qtyNum;
  }
  await material.save();

  const transaction = await StockTransaction.create({
    material: material._id,
    materialName: material.name,
    unit: material.unit,
    type,
    qty: qtyNum,
    donorName: (donorName || '').trim(),
    note: (note || '').trim(),
    recordedBy: req.user.id
  });

  res.status(201).json(transaction);
});

// POST /api/inventory/transactions/batch  { entries: [{ material, qty }, ...] } — mirrors saveConsumptionBatch()
// Always type: 'consumption'. Partial-success: failing entries are skipped, not a hard failure.
router.post('/transactions/batch', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { entries } = req.body;
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'entries is required' });
  }

  const created = [];
  const skipped = [];

  for (const entry of entries) {
    const { material: materialId, qty } = entry || {};
    const qtyNum = Number(qty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) continue; // skip without hitting the DB

    if (!materialId || !mongoose.Types.ObjectId.isValid(materialId)) {
      skipped.push({ material: materialId, name: undefined, reason: 'Material not found' });
      continue;
    }

    const updated = await RawMaterial.findOneAndUpdate(
      { _id: materialId, currentStock: { $gte: qtyNum } },
      { $inc: { currentStock: -qtyNum } },
      { new: true }
    );

    if (!updated) {
      const existing = await RawMaterial.findById(materialId);
      skipped.push({
        material: materialId,
        name: existing ? existing.name : undefined,
        reason: existing ? 'Not enough stock' : 'Material not found'
      });
      continue;
    }

    const transaction = await StockTransaction.create({
      material: updated._id,
      materialName: updated.name,
      unit: updated.unit,
      type: 'consumption',
      qty: qtyNum,
      recordedBy: req.user.id
    });
    created.push(transaction);
  }

  res.status(201).json({ created, skipped });
});

// PATCH /api/inventory/transactions/:id  { qty?, donorName?, note? } — correct a previously logged
// transaction. qty changes reverse the old effect on currentStock and reapply the new one.
router.patch('/transactions/:id', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { qty, donorName, note } = req.body;
  if (qty == null && donorName == null && note == null) {
    return res.status(400).json({ error: 'qty, donorName, or note is required' });
  }

  const tx = await StockTransaction.findById(req.params.id);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });

  const material = await RawMaterial.findById(tx.material);
  if (!material) return res.status(404).json({ error: 'Material no longer exists' });

  let newQty = tx.qty;
  if (qty != null) {
    const qtyNum = Number(qty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      return res.status(400).json({ error: 'qty must be a number greater than 0' });
    }
    newQty = qtyNum;
  }

  // Reverse the transaction's old effect, then reapply with the new qty.
  const reversed = material.currentStock + (tx.type === 'donation' ? -tx.qty : tx.qty);
  const projected = reversed + (tx.type === 'donation' ? newQty : -newQty);
  if (projected < 0) return res.status(400).json({ error: 'Not enough stock for this change' });

  material.currentStock = projected;
  await material.save();

  tx.qty = newQty;
  if (donorName != null) tx.donorName = donorName.trim();
  if (note != null) tx.note = note.trim();
  await tx.save();

  res.json(tx);
});

// DELETE /api/inventory/transactions/:id — reverses the transaction's effect on currentStock
router.delete('/transactions/:id', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const tx = await StockTransaction.findById(req.params.id);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });

  const material = await RawMaterial.findById(tx.material);
  if (material) {
    material.currentStock = Math.max(0, material.currentStock + (tx.type === 'donation' ? -tx.qty : tx.qty));
    await material.save();
  }

  await tx.deleteOne();
  res.json({ ok: true });
});

// GET /api/inventory/transactions?material=&type=&donorName=&from=&to= — mirrors loadInventoryHistory()
router.get('/transactions', requireAuth, requireRole('cook', 'incharge'), async (req, res) => {
  const { material, type, donorName, from, to } = req.query;
  const query = {};

  if (material) query.material = material;
  if (type) {
    if (!TX_TYPES.includes(type)) return res.status(400).json({ error: `type must be one of ${TX_TYPES.join(', ')}` });
    query.type = type;
  }
  if (donorName) query.donorName = { $regex: donorName, $options: 'i' };
  if (from || to) {
    query.createdAt = {};
    if (from) query.createdAt.$gte = dayRange(from).start;
    if (to) query.createdAt.$lte = dayRange(to).end;
  }

  const transactions = await StockTransaction.find(query).sort({ createdAt: -1 });
  res.json(transactions);
});

module.exports = router;
