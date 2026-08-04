const mongoose = require('mongoose');

const cookingItemSchema = new mongoose.Schema({
  station: { type: String, required: true },
  shift: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  dish: { type: String, required: true },
  meal: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  section: { type: String, required: true },
  counter: { type: String, default: '' },
  qty: { type: Number, required: true, min: 0 },
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true },
  status: { type: String, enum: ['Prepping', 'Cooking', 'Ready', 'Served'], required: true, default: 'Prepping' }
}, { timestamps: true });

cookingItemSchema.index({ station: 1, shift: 1, dish: 1, meal: 1, counter: 1 }, { unique: true });

const CookingItem = mongoose.model('CookingItem', cookingItemSchema);

// Older docs were unique on {station,shift,dish,meal} only (one card per dish
// per meal, no counter). That index now blocks separate cards for the same
// dish+meal at different counters, so drop it once the counter-scoped index
// above takes over. Safe no-op if it's already gone.
mongoose.connection.once('connected', () => {
  CookingItem.collection.dropIndex('station_1_shift_1_dish_1_meal_1').catch(() => {});
});

module.exports = CookingItem;
