# Inventory API spec — RawMaterial / StockTransaction

Self-contained implementation spec for the "Raw Materials" feature. The frontend
(`kitchen-frontend/app.js`) is already built against this exact contract — do not
deviate from the request/response shapes below without checking the calling code
referenced in each section.

## Conventions (match the rest of kitchen-backend)

- Plain `express.Router()` per resource, mounted in `src/server.js`:
  `const inventoryRoutes = require('./routes/inventory'); app.use('/api/inventory', inventoryRoutes);`
  (add it alongside the other `app.use('/api/...')` lines).
- Mongoose models in `src/models/`, one file per model, `{ timestamps: true }`.
- Auth via existing `src/middleware/auth.js`: `requireAuth` on every route, plus
  `requireRole('cook', 'incharge')` — the Raw Materials tab is open to both roles
  (see `TASKS` entry `{ key: 'inventory', ..., roles: ['cook','incharge'] }` in
  `kitchen-frontend/app.js`), unlike incharge-only screens like readings/remaining/closing.
- Errors are always `res.status(code).json({ error: 'message' })`. Reuse the
  400 (validation) / 404 (not found) / 409 (conflict) pattern used in
  `src/routes/settings.js` and `src/routes/remaining.js`.
- No `station`/`shift` scoping — inventory is a single shared pool for the whole
  kitchen (the frontend never sends those params to `/inventory/*`, unlike
  production/cooking/meals/etc).
- `recordedBy: req.user.id` on writes, same as `src/routes/remaining.js`.

## Models

### `src/models/RawMaterial.js`

```js
{
  name: { type: String, required: true, trim: true },
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true },
  lowStockThreshold: { type: Number, min: 0, default: 0 },
  currentStock: { type: Number, min: 0, default: 0 },
}, { timestamps: true }
```

- `currentStock` is **never** set directly by the materials CRUD endpoints — it is
  only ever mutated by transaction endpoints (donation / consumption / batch).
  `POST`/`PATCH /materials` must ignore any `currentStock` field in the body.
- Enforce case-insensitive uniqueness on `name` (two materials named `Oil` / `oil`
  is a bug, not a feature). Either a unique index with a collation, or an explicit
  pre-check in the route + friendly 409 on duplicate — either is fine, but the
  route must return `409 { error: '<name> already exists' }`, not a raw Mongo
  duplicate-key error.

### `src/models/StockTransaction.js`

```js
{
  material: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
  materialName: { type: String, required: true },   // snapshot at write time
  unit: { type: String, enum: ['kg', 'L', 'pcs'], required: true }, // snapshot at write time
  type: { type: String, enum: ['donation', 'consumption'], required: true },
  qty: { type: Number, required: true, min: 0.01 },
  donorName: { type: String, trim: true, default: '' },
  note: { type: String, trim: true, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true }
```

- `materialName` and `unit` are **denormalized snapshots**, copied from the
  `RawMaterial` doc at the moment the transaction is written. This is why the
  history list (`kitchen-frontend/app.js` `renderInventory`, the `historyRows`
  block ~line 1130) reads `t.materialName` / `t.unit` straight off the
  transaction — it never joins back to `RawMaterial`. It also means renaming a
  material or changing its unit later must not rewrite past transactions, and a
  material can be deleted without corrupting history display.
- Index: `{ material: 1, createdAt: -1 }` and `{ type: 1, createdAt: -1 }`.

## Routes — `src/routes/inventory.js`

All routes: `requireAuth, requireRole('cook', 'incharge')`.

### `GET /api/inventory/materials`

Called by `loadInventory()` (app.js:196), no query params.

Returns all materials sorted by `name` asc:

```json
[{ "_id": "...", "name": "Oil", "unit": "L", "currentStock": 12.5, "lowStockThreshold": 5, "createdAt": "...", "updatedAt": "..." }]
```

The frontend computes the low-stock badge itself
(`m.lowStockThreshold > 0 && m.currentStock < m.lowStockThreshold`) — no
server-side flag needed.

### `POST /api/inventory/materials`

Called by `addMaterial()` (app.js:440): `{ name, unit, lowStockThreshold }`.

- Validate: `name` non-empty string, `unit` one of `kg|L|pcs`. Both required
  → `400`.
- `lowStockThreshold`: coerce to `Number`, default `0` if missing/NaN/negative.
- Duplicate name (case-insensitive) → `409 { error: '<name> already exists' }`.
- Create with `currentStock: 0`. Respond `201` with the created doc.

### `PATCH /api/inventory/materials/:id`

Called by `saveEditMaterial()` (app.js:457): `{ name, unit, lowStockThreshold }`.

- Same validation as create. Duplicate-name check must exclude the doc being
  edited.
- `404 { error: 'Material not found' }` if `:id` doesn't resolve.
- Only `name`, `unit`, `lowStockThreshold` are mutable here — never
  `currentStock`.
- Respond `200` with the updated doc.

### `DELETE /api/inventory/materials/:id`

Called by `deleteMaterial()` (app.js:466), no body.

- `404` if not found.
- **Block deletion while `currentStock !== 0`**:
  `409 { error: 'Cannot delete <name> — it still has <currentStock> <unit> in stock. Log it as consumed first.' }`.
  Rationale: this is the only signal an operator has that physical stock is
  unaccounted for; past `StockTransaction` rows are safe to keep either way
  since they don't reference the live material doc for display (see snapshot
  note above), but a nonzero balance getting silently discarded would be a data
  loss for the kitchen's stock count.
- On success, respond `200 { ok: true }` (the frontend just calls
  `loadInventory()` after and ignores the body).

### `POST /api/inventory/transactions`

Called by `saveDonation()` (app.js:480), always with `type: 'donation'`:
`{ material, type, qty, donorName, note }`. The endpoint itself should support
both transaction types generically (donation is the only one the current UI
drives through this single-entry path; consumption is logged in bulk via the
batch endpoint below).

- Validate: `material` must resolve to an existing `RawMaterial` (`404` if
  not), `type` must be `donation|consumption`, `qty` must be a number `> 0`
  (`400` otherwise).
- `donorName`/`note`: trim, store as `''` if omitted. (Meaningful for
  donations; harmless if sent for a consumption entry.)
- Effect on stock:
  - `donation` → `$inc currentStock by +qty`, always succeeds.
  - `consumption` → only succeeds if `currentStock >= qty`, else
    `400 { error: 'Not enough stock' }`.
- Snapshot `materialName`/`unit` from the material doc onto the transaction.
- Respond `201` with the created transaction.

### `POST /api/inventory/transactions/batch`

Called by `saveConsumptionBatch()` (app.js:493): `{ entries: [{ material, qty }, ...] }`.
Always `type: 'consumption'`. This is "Log today's consumption" — one row per
material, saved in a single call.

- For each entry, atomically guard against overdrawing stock — e.g.
  `RawMaterial.findOneAndUpdate({ _id: material, currentStock: { $gte: qty } }, { $inc: { currentStock: -qty } }, { new: true })`.
  If that returns `null` (material missing, or insufficient stock), the entry
  is **skipped**, not a hard failure for the whole batch.
- For every entry that succeeds, create the corresponding `StockTransaction`
  (`type: 'consumption'`, snapshotted `materialName`/`unit`).
- `qty <= 0` entries are skipped without hitting the DB (the frontend already
  filters these out client-side, but don't trust that).
- Response shape (the frontend checks `res.skipped && res.skipped.length` —
  app.js:496 — to show a partial-success toast):

```json
{
  "created": [ /* StockTransaction docs */ ],
  "skipped": [ { "material": "<id>", "name": "Oil", "reason": "Not enough stock" } ]
}
```

- `entries` missing/empty → `400 { error: 'entries is required' }`.

### `GET /api/inventory/transactions`

Called by `loadInventoryHistory()` (app.js:204):
`?material=<id>` (omitted entirely when the "All" chip is selected — see `qs()`
dropping `null` values).

Support these optional query filters (only `material` is wired up in the
current UI, but the ledger is specced as filterable by donation/consumption,
donor, and date — build the endpoint to take all of them so the UI can grow
into it without a backend change):

- `material` — exact `RawMaterial` id.
- `type` — `donation|consumption`.
- `donorName` — case-insensitive partial match.
- `from`, `to` — `YYYY-MM-DD`, inclusive day range on `createdAt` (reuse
  `src/utils/dayRange.js` pattern: `from` → start of day UTC, `to` → end of day
  UTC).

Sort `createdAt` desc. Response is a flat array of transactions (matches
`ih.data.map(t => ...)` in `renderInventory`, app.js:1130):

```json
[{ "_id": "...", "materialName": "Oil", "unit": "L", "type": "donation", "qty": 5, "donorName": "Ravi", "note": "", "createdAt": "..." }]
```

## Wiring

1. `src/models/RawMaterial.js`, `src/models/StockTransaction.js`.
2. `src/routes/inventory.js` exporting the router above.
3. In `src/server.js`: require the router and `app.use('/api/inventory', inventoryRoutes)`.

## Manual verification

With the server running (`npm start` / `npm run dev`), against a logged-in
bearer token:

1. `POST /api/inventory/materials` a couple of materials.
2. `GET /api/inventory/materials` — confirm `currentStock: 0` on both.
3. `POST /api/inventory/transactions` a donation on one — confirm
   `currentStock` increments and a transaction row appears via
   `GET /api/inventory/transactions`.
4. `POST /api/inventory/transactions/batch` consuming more than is in stock for
   one material and a valid amount for another — confirm the valid one lands,
   the overdrawn one comes back in `skipped`, and `currentStock` only changed
   for the successful one.
5. `DELETE` a material with nonzero stock — confirm `409`; zero it out via a
   consumption entry equal to the remaining stock, then delete — confirm `200`.
