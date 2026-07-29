const mongoose = require('mongoose');

const meterReadingSchema = new mongoose.Schema({
  station: { type: String, required: true },
  date: { type: String, required: true }, // 'YYYY-MM-DD'
  type: { type: String, enum: ['lpg', 'water', 'power'], required: true },
  value: { type: Number, required: true },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });

meterReadingSchema.index({ station: 1, type: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('MeterReading', meterReadingSchema);
