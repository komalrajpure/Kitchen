const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
  t: { type: String, required: true },
  done: { type: Boolean, default: false },
  doneBy: { type: String, default: '' }
}, { _id: false });

const checklistSchema = new mongoose.Schema({
  station: { type: String, required: true },
  type: { type: String, enum: ['hygiene', 'closing'], required: true },
  date: { type: String, required: true }, // 'YYYY-MM-DD'
  items: { type: [itemSchema], required: true },
  submitted: { type: Boolean, default: false },
  submittedAt: { type: Date },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

checklistSchema.index({ station: 1, type: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('Checklist', checklistSchema);
