// Turns a 'YYYY-MM-DD' string into a UTC day range, for filtering by createdAt.
function dayRange(dateStr) {
  const start = new Date(`${dateStr}T00:00:00.000Z`);
  const end = new Date(`${dateStr}T23:59:59.999Z`);
  return { start, end };
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

module.exports = { dayRange, todayStr };
