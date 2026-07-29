const mongoose = require('mongoose');

const mealCountSchema = new mongoose.Schema({
  station: { type: String, required: true },
  shift: { type: String, enum: ['Breakfast', 'Lunch', 'Dinner'], required: true },
  date: { type: String, required: true }, // 'YYYY-MM-DD'
  key: { type: String, required: true },
  label: { type: String, required: true },
  dish: { type: String, required: true },
  count: { type: Number, required: true, default: 0, min: 0 }
}, { timestamps: true });

mealCountSchema.index({ station: 1, shift: 1, date: 1, key: 1, dish: 1 }, { unique: true });

const MealCount = mongoose.model('MealCount', mealCountSchema);

// Older docs were unique on {station,shift,date,key} only (one count per counter
// per day, no dish). That index now blocks logging more than one dish per counter
// per day, so drop it once the dish-scoped index above takes over. Safe no-op if
// it's already gone.
mongoose.connection.once('connected', () => {
  MealCount.collection.dropIndex('station_1_shift_1_date_1_key_1').catch(() => {});
});

module.exports = MealCount;
