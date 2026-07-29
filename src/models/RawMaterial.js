const mongoose = require('mongoose');

const rawMaterialSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true },
  lowStockThreshold: { type: Number, min: 0, default: 0 },
  currentStock: { type: Number, min: 0, default: 0 }
}, { timestamps: true });

// Case-insensitive uniqueness on name — backstop alongside the route-level
// pre-check (which produces the friendly 409 message).
rawMaterialSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('RawMaterial', rawMaterialSchema);
