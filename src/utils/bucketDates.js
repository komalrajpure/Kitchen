// Shared day/month/year bucketing helpers for history endpoints (readings, remaining food).
const BUCKETS = ['day', 'month', 'year'];

function dateUTC(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function toISO(d) { return d.toISOString().slice(0, 10); }

function bucketKey(dateStr, bucket) {
  if (bucket === 'year') return dateStr.slice(0, 4);
  if (bucket === 'month') return dateStr.slice(0, 7);
  return dateStr;
}
function nextBucketKey(key, bucket) {
  if (bucket === 'year') return String(Number(key) + 1);
  if (bucket === 'month') {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(Date.UTC(y, m, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  const d = dateUTC(key);
  d.setUTCDate(d.getUTCDate() + 1);
  return toISO(d);
}
function enumerateBucketKeys(from, to, bucket) {
  const keys = [];
  let cursor = bucketKey(from, bucket);
  const last = bucketKey(to, bucket);
  while (true) {
    keys.push(cursor);
    if (cursor === last) break;
    cursor = nextBucketKey(cursor, bucket);
  }
  return keys;
}
// Last day of the bucket that `key` names, capped at `cap` (an ISO date string).
function bucketEndDate(key, bucket, cap) {
  let end;
  if (bucket === 'year') end = `${key}-12-31`;
  else if (bucket === 'month') {
    const [y, m] = key.split('-').map(Number);
    end = toISO(new Date(Date.UTC(y, m, 0)));
  } else end = key;
  return end > cap ? cap : end;
}

module.exports = { BUCKETS, dateUTC, toISO, bucketKey, nextBucketKey, enumerateBucketKeys, bucketEndDate };
