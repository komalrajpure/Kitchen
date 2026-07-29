require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { connectDB } = require('./db');
const authRoutes = require('./routes/auth');
const productionRoutes = require('./routes/production');
const cookingRoutes = require('./routes/cooking');
const checklistRoutes = require('./routes/checklists');
const readingsRoutes = require('./routes/readings');
const mealsRoutes = require('./routes/meals');
const remainingRoutes = require('./routes/remaining');
const settingsRoutes = require('./routes/settings');
const inventoryRoutes = require('./routes/inventory');
const app = express();
app.use(cors());
app.use(express.json());
app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/production', productionRoutes);
app.use('/api/cooking', cookingRoutes);
app.use('/api/checklists', checklistRoutes);
app.use('/api/readings', readingsRoutes);
app.use('/api/meals', mealsRoutes);
app.use('/api/remaining', remainingRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});
const PORT = process.env.PORT || 4000;
connectDB()
  .then(() => app.listen(PORT, () => console.log(`kitchen-backend listening on port ${PORT}`)))
  .catch((err) => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
