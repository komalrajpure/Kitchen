const mongoose = require('mongoose');

const MealListSchema = new mongoose.Schema({
  Breakfast: { type: [String], default: [] },
  Lunch: { type: [String], default: [] },
  Dinner: { type: [String], default: [] }
}, { _id: false });

const DayMapSchema = new mongoose.Schema({
  Monday: { type: [String], default: [] },
  Tuesday: { type: [String], default: [] },
  Wednesday: { type: [String], default: [] },
  Thursday: { type: [String], default: [] },
  Friday: { type: [String], default: [] },
  Saturday: { type: [String], default: [] },
  Sunday: { type: [String], default: [] }
}, { _id: false });

// Per meal: `fixed` dishes are always served every day; `pool` is every dish
// that *could* be served; `selected` records which pool dishes are turned on
// for each day of the week. A day's actual menu = fixed + selected[day].
const MealMenuSchema = new mongoose.Schema({
  fixed: { type: [String], default: [] },
  pool: { type: [String], default: [] },
  selected: { type: DayMapSchema, default: () => ({}) }
}, { _id: false });

const WeeklyMenuSchema = new mongoose.Schema({
  Breakfast: { type: MealMenuSchema, default: () => ({}) },
  Lunch: { type: MealMenuSchema, default: () => ({}) },
  Dinner: { type: MealMenuSchema, default: () => ({}) }
}, { _id: false });

const settingsSchema = new mongoose.Schema({
  weeklyMenu: { type: WeeklyMenuSchema, default: () => ({}) },
  sections: { type: MealListSchema, default: () => ({}) },
  routes: { type: [String], default: [] }
}, { timestamps: true });

module.exports = mongoose.model('Settings', settingsSchema);
