# Family Organiser — Beta (Stage 1)

A proper external web app for beta-testing the family organiser with real
families. One account per family; each family sees **only its own data**.

Working title: **Family Organiser — Beta**. Change the name in one place:
`APP_NAME` in `server.js` (and the `APP_NAME` constant in
`public/index.html`). Do **not** use "Fam-ly" / "Famly" (trademark conflict)
or "Parenting Schedule" (the product is a family organiser now, the roster
is only one part of it).

## Stack

- Node.js 24 + Express (no build step — the frontend is server-served
  HTML/CSS/JS in `public/`)
- SQLite via Node's built-in `node:sqlite` (no native compilation, no
  paid services). Database file lives in `data/` (or `$DATA_DIR`).
- Auth: bcrypt password hashing + JWT (30-day sessions). Every API query
  is scoped by `family_id` taken from the verified JWT.
- Weather: Open-Meteo (free, no key), default Wollert, VIC.
- No payments. Family Plus ($59/year / $6.99/month) is a future preview
  only and is **not** wired in Stage 1.

## Run locally

```bash
cd beta-web-app
npm install
npm start
# open http://localhost:3000
```

Create a family account from the sign-in screen (family name, your name,
email, password 8+ characters). The app starts **empty** — a blank
template, no names or roster pre-filled.

Optional demo family (generic test data only, no personal data):

```bash
npm run seed:demo
# sign in as demo@family.test / Demo1234!
```

Set a real secret in production: copy `.env.example` to `.env` and set
`JWT_SECRET` to a long random string (the server reads `process.env`;
`node server.js` does not load `.env` itself — use your host's env vars,
or `JWT_SECRET=… npm start`).

## Deploy (primary: Railway)

Railway is the primary deploy target because it runs the Dockerfile
as-is with a persistent volume for the SQLite file.

1. Push this folder to a Git repo (GitHub/GitLab).
2. In Railway: New Project → Deploy from GitHub repo → select it.
   Railway detects the `Dockerfile`.
3. Add a Volume, mount path `/data` (this is where the SQLite database
   lives — without it, data is lost on redeploy).
4. Set variables: `JWT_SECRET` (long random string), `DATA_DIR=/data`.
   `PORT` is provided by Railway automatically.
5. Deploy. Railway gives you a public `https://…up.railway.app` URL —
   share that with beta families. Each family signs up for its own
   account; no admin step is needed.

Alternatives (same Dockerfile, same env vars):
- **Render:** New Web Service → Docker → add a Persistent Disk mounted
  at `/data`, set `JWT_SECRET` and `DATA_DIR=/data`.
- **Fly.io:** `fly launch` (Dockerfile), `fly volumes create data --size 1`,
  mount it at `/data` in `fly.toml`, `fly secrets set JWT_SECRET=…`.
- **Any VPS / Docker host:** `docker build -t family-organiser . &&
  docker run -d -p 3000:3000 -v fo-data:/data -e JWT_SECRET=… family-organiser`

## What Stage 1 includes

- **Auth + multi-tenancy:** sign-up / login per family, invite extra
  family logins in Settings. Strict `family_id` isolation on every query.
- **Dashboard:** On now / Up next hero (up to 3 items, person-initials
  discs — not task-type badges), This week / Next week ribbon with
  Weekly workload balance, weather line (click for the whole-week
  forecast; after 9pm it shows tomorrow), What to wear page.
- **Week view:** Mon–Sun tabs, one day at a time, Google-Calendar-style
  time bar (6am–9pm), tasks as blocks at real times, overlapping tasks
  side-by-side, red "now" line, trip banners, to-dos below.
  **Month view:** Week | Month toggle, Google-style month grid, day chips
  show titles only (no leading times), tap a day to open it in week view.
- **Tasks:** add with date entry + day dropdown kept in sync,
  category-first (Childcare, Chores, Events, Personal, Work), title/
  category-only presets (no preset times/days/notes), recurring weekly
  or this-week-only. Work and Personal never count toward workload;
  clash warnings on save. Editing/deleting returns to week view.
- **Family:** name, optional relationship (free text), date of birth,
  "About them" note, Adult/Child, Carer role Primary / Secondary (only
  one of each — choosing a role moves it; children can't hold a role).
  Weekly workload balance is only between the primary and secondary
  carers and counts only their tasks; until both roles are set it shows
  a prompt to set them.
- **Meals:** Today card, manual meal planning, quick recipes only
  (prep + cook ≤ 15 min combined, enforced), settable weekly grocery
  budget, grocery list builder from planned meals with estimated cost
  vs budget bar and per-item prices. Meal line is time-aware:
  "Tonight:" before 7pm, "Next meal:" after; lunch drops out after 1pm.
  (The AI meal planner from the Muse version is out of scope.)
- **Trips** (name, destination with Google Maps link, date range, who's
  going; banner on covered days, dashboard Coming up), **To-dos**
  (quick-add, due dates/owners, tickable in week view), **Health**
  (records for child and named parents — who it's for on every record),
  **Events** (type presets + Other, date, start/end, who's going,
  location with Google Maps link, notes; never count toward workload),
  **Birthdays** (manual entry + list).
- **Design:** blue + green carer palette (first carer #2563EB, second
  #22C55E, cycling bright palette), muted task colours (chores brown,
  childcare slate, events charcoal) — bright = person, muted = task
  type. "Task", not "block", in the visible UI.
- **Calendar import:** manual `.ics` file import on the Events page.

## What is NOT in Stage 1 (Stage 2)

- Google Calendar sync (needs OAuth per family — a real integration,
  not a config switch). The `.ics` import is the Stage 1 stand-in.
- Google Contacts birthday sync (birthdays are manual in Stage 1).
- AI meal planner / AI assistant / "Fix this week" (manual planning only).
- Payments / Family Plus gating, push notifications, native apps
  (TestFlight / Google Play).
- Password reset by email (admin can reset via the database for now;
  add an email provider in Stage 2 if needed).

## Smoke test (what was verified locally)

```bash
npm install && npm start
curl localhost:3000/api/status
# sign up, sign in, create a member, create a task, list tasks,
# and confirm a second family cannot see the first family's data
```

## Files

- `server.js` — Express API + SQLite schema + auth + all endpoints
- `public/index.html`, `public/app.js`, `public/styles.css` — the SPA
- `seed-demo.js` — optional generic demo family
- `Dockerfile`, `.env.example` — deployment
