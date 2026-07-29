# kitchen-backend

Express + Mongoose API backing the Kitchen Console device, stored in MongoDB Atlas.

## 1. Atlas setup (one time)

1. Create a free cluster at https://cloud.mongodb.com (M0 tier is enough to start).
2. *Database Access* → add a database user (username + password).
3. *Network Access* → allow your machine's IP (or the server's IP once deployed).
4. *Database* → *Connect* → *Drivers* → copy the `mongodb+srv://...` connection string.

## 2. Local setup

```
cd kitchen-backend
npm install
copy .env.example .env
```

Edit `.env`:
- `MONGODB_URI` — paste your Atlas connection string, filling in `<username>`, `<password>`, and setting the database name to `kitchen_console`.
- `JWT_SECRET` — generate one:
  ```
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```

## 3. Create your first user

Account creation via the API requires an existing `incharge` token (chicken-and-egg), so bootstrap the first user from the CLI:

```
node src/scripts/createUser.js priya.incharge secret123 "Priya Nair" incharge "Central Kitchen · Main Campus"
```

Every user after that can be created by an incharge user via `POST /api/auth/users` (see below).

## 4. Run it

```
npm run dev      # auto-restarts on file changes
npm start        # plain run
```

Server starts on `http://localhost:4000` (or `PORT` from `.env`).

## 5. Auth flow

```
POST /api/auth/login          { username, password } -> { token, user }
GET  /api/auth/me             Bearer token           -> { user }
POST /api/auth/users          Bearer token (incharge) -> creates a cook or incharge account
```

Send `Authorization: Bearer <token>` on every other request below.

## 6. Resource endpoints

All list/query endpoints take `station` (matches the device's `station` prop, e.g. `"Central Kitchen · Main Campus"`) and most take `shift` (`Breakfast` | `Lunch` | `Dinner`) and an optional `date` (`YYYY-MM-DD`, defaults to today).

| Screen | Method & path | Role | Notes |
|---|---|---|---|
| Production Log | `GET /api/production?station=&shift=&date=` | cook, incharge | |
| | `POST /api/production` | cook, incharge | body: `{station,shift,dish,meal,section,qty,unit,status,cook,vols}` — also upserts the matching Cooking Status entry |
| Cooking Status | `GET /api/cooking?station=&shift=` | cook, incharge | |
| | `PATCH /api/cooking/:id/advance` | cook, incharge | advances Prepping → Cooking → Ready → Served |
| Hygiene Check | `GET /api/checklists/hygiene?station=&date=` | cook, incharge | creates the day's checklist on first call |
| | `PATCH /api/checklists/hygiene/:date/:idx` | cook, incharge | body: `{station}` — toggles one item |
| Meals Served | `GET /api/meals?station=&shift=&date=` | cook, incharge | seeds the 4 default counters at 0 |
| | `PATCH /api/meals/:key` | cook, incharge | body: `{station,shift,date,amount}` — increments (amount can be negative) |
| Meter Readings | `GET /api/readings?station=&date=` | incharge | returns `{lpg:{value,prev}, water:{...}, power:{...}}` |
| | `POST /api/readings` | incharge | body: `{station,date,type,value}` |
| Remaining Food | `GET /api/remaining?station=&shift=&date=` | incharge | |
| | `POST /api/remaining` | incharge | body: `{station,shift,item,qty,unit,route}` |
| Daily Closing | `GET /api/checklists/closing?station=&date=` | incharge | |
| | `PATCH /api/checklists/closing/:date/:idx` | incharge | body: `{station}` |
| | `POST /api/checklists/closing/:date/submit` | incharge | body: `{station}` — 400s if any item is unticked |

## 7. Wiring the frontend

The component in `Kitchen Device.dc.html` currently keeps all of this in local `state` with no network calls. To connect it:
- Add a login screen (or a hardcoded dev token) that calls `POST /api/auth/login` and stores the JWT.
- In each mutation method (`saveProduction`, `advance`, `toggleHy`, `bumpMeal`, `kpSave`, `saveRemaining`, `toggleCl`/`submitClosing`), replace the local `setState` mutation with a `fetch()` call to the matching endpoint above, then update `state` from the response.
- On mount / screen change, `fetch()` the `GET` endpoint for the active screen instead of relying on the hardcoded seed data in `state`.
