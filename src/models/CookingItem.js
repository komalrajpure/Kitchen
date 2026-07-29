const mongoose = require('mongoose');

const cookingItemSchema = new mongoose.Schema({
  station: { type: String, required: true },
  shift: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  dish: { type: String, required: true },
  meal: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  section: { type: String, required: true },
  qty: { type: Number, required: true, min: 0 },
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true },
  status: { type: String, enum: ['Prepping', 'Cooking', 'Ready', 'Served'], required: true, default: 'Prepping' }
}, { timestamps: true });

cookingItemSchema.index({ station: 1, shift: 1, dish: 1, meal: 1 }, { unique: true });

module.exports = mongoose.model('CookingItem', cookingItemSchema);
