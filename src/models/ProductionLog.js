const mongoose = require('mongoose');

const productionLogSchema = new mongoose.Schema({
  station: { type: String, required: true },
  shift: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  dish: { type: String, required: true },
  meal: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  section: { type: String, required: true },
  counter: { type: String, default: '' },
  qty: { type: Number, required: true, min: 0 },
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true },
  status: { type: String, enum: ['Prepping', 'Cooking', 'Ready', 'Served'], required: true },
  cook: { type: String, default: '' },
  vols: { type: Number, default: 0, min: 0 },
  loggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

productionLogSchema.index({ station: 1, shift: 1, createdAt: -1 });

module.exports = mongoose.model('ProductionLog', productionLogSchema);
