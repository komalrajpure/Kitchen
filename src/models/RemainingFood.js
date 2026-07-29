const mongoose = require('mongoose');

const remainingFoodSchema = new mongoose.Schema({
  station: { type: String, required: true },
  shift: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  item: { type: String, required: true },
  total: { type: Number, min: 0 },
  spent: { type: Number, min: 0 },
  qty: { type: Number, required: true, min: 0 },
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true },
  route: { type: String, required: true },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

remainingFoodSchema.index({ station: 1, shift: 1, createdAt: -1 });

module.exports = mongoose.model('RemainingFood', remainingFoodSchema);
