const mongoose = require('mongoose');

const MealListSchema = new mongoose.Schema({
  Breakfast: { type: [String], default: [] },
  Lunch: { type: [String], default: [] },
  Dinner: { type: [String], default: [] }
}, { _id: false });

const settingsSchema = new mongoose.Schema({
  dishes: { type: MealListSchema, default: () => ({}) },
  sections: { type: MealListSchema, default: () => ({}) },
  routes: { type: [String], default: [] }
}, { timestamps: true });

module.exports = mongoose.model('Settings', settingsSchema);
