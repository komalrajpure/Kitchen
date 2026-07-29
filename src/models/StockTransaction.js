const mongoose = require('mongoose');

const stockTransactionSchema = new mongoose.Schema({
  material: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
  materialName: { type: String, required: true }, // snapshot at write time
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true }, // snapshot at write time
  type: { type: String, enum: ['donation', 'consumption'], required: true },
  qty: { type: Number, required: true, min: 0.01 },
  donorName: { type: String, trim: true, default: '' },
  note: { type: String, trim: true, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

stockTransactionSchema.index({ material: 1, createdAt: -1 });
stockTransactionSchema.index({ type: 1, createdAt: -1 });

module.exports = mongoose.model('StockTransaction', stockTransactionSchema);
