// Family Organiser — Beta (Stage 1)
// Node 24 + Express + built-in node:sqlite (SQLite, no native build step)
// Auth: bcryptjs + JWT. Every row is scoped by family_id — enforced in
// every query via req.familyId (from the verified JWT). No payments.
'use strict';
const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { DatabaseSync } = require('node:sqlite');

const APP_NAME = process.env.APP_NAME || 'Family Organiser — Beta';
const PORT = parseInt(process.env.PORT || '3000', 10);
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me-in-production';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'family-organiser.db');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS families (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, name TEXT NOT NULL, relationship TEXT DEFAULT '', dob TEXT DEFAULT '', about TEXT DEFAULT '', type TEXT NOT NULL DEFAULT 'adult' CHECK (type IN ('adult','child')), carer_role TEXT DEFAULT '' CHECK (carer_role IN ('','primary','secondary')), color_index INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Childcare' CHECK (category IN ('Childcare','Chores','Events','Personal','Work')), member_id INTEGER, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, recurring TEXT NOT NULL DEFAULT 'once' CHECK (recurring IN ('once','weekly')), notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, title TEXT NOT NULL, event_type TEXT NOT NULL DEFAULT 'Other', date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, who TEXT DEFAULT '[]', location TEXT DEFAULT '', notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS trips (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, name TEXT NOT NULL, destination TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, who TEXT DEFAULT '[]', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS todos (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, title TEXT NOT NULL, due_date TEXT DEFAULT '', owner_member_id INTEGER, done INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS meals (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, date TEXT NOT NULL, meal_type TEXT NOT NULL CHECK (meal_type IN ('lunch','dinner')), title TEXT NOT NULL, prep_minutes INTEGER NOT NULL DEFAULT 0, cook_minutes INTEGER NOT NULL DEFAULT 0, notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS grocery_items (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, name TEXT NOT NULL, aisle TEXT DEFAULT '', price_cents INTEGER NOT NULL DEFAULT 0, qty INTEGER NOT NULL DEFAULT 1, meal_id INTEGER, checked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS health_records (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, member_id INTEGER NOT NULL, title TEXT NOT NULL, record_date TEXT NOT NULL, record_type TEXT NOT NULL DEFAULT 'Note', notes TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS birthdays (id INTEGER PRIMARY KEY AUTOINCREMENT, family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, name TEXT NOT NULL, month_day TEXT NOT NULL, member_id INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings (family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE, "key" TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (family_id, "key"));
CREATE INDEX IF NOT EXISTS idx_tasks_family_date ON tasks(family_id, date);
CREATE INDEX IF NOT EXISTS idx_events_family_date ON events(family_id, date);
`);

// ---------- helpers ----------
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function minutes(t) { const [h, m] = String(t || '00:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); }
function overlap(aStart, aEnd, bStart, bEnd) { return minutes(aStart) < minutes(bEnd) && minutes(bStart) < minutes(aEnd); }
function isoDate(d) { return d.toISOString().slice(0, 10); }
function addDays(dateStr, n) { const d = new Date(dateStr + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDate(d); }
function weekStart(dateStr) { const d = new Date(dateStr + 'T12:00:00'); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return isoDate(d); } // Monday
function parseWho(v) { try { return JSON.parse(v || '[]'); } catch { return []; } }

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not signed in' });
  try {
    const p = jwt.verify(token, JWT_SECRET);
    req.userId = p.userId; req.familyId = p.familyId; req.userName = p.name;
    next();
  } catch { return res.status(401).json({ error: 'Session expired — please sign in again' }); }
}
function fid(req) { return req.familyId; }
function q(sql, ...params) { return db.prepare(sql).all(...params); }
function get(sql, ...params) { return db.prepare(sql).get(...params); }
function run(sql, ...params) { return db.prepare(sql).run(...params); }
function settingsGet(familyId, key, fallback) {
  const row = get('SELECT value FROM settings WHERE family_id=? AND "key"=?', familyId, key);
  return row ? row.value : fallback;
}
function settingsSet(familyId, key, value) {
  run('INSERT INTO settings (family_id,"key",value) VALUES (?,?,?) ON CONFLICT(family_id,"key") DO UPDATE SET value=excluded.value', familyId, key, String(value));
}
function memberMap(familyId) {
  const m = {}; for (const r of q('SELECT * FROM members WHERE family_id=? ORDER BY id', familyId)) m[r.id] = r;
  return m;
}
const CARER_COLOURS = ['#2563EB', '#22C55E', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4'];
function colourFor(member) {
  if (!member) return '#64748B';
  return CARER_COLOURS[(member.color_index || 0) % CARER_COLOURS.length];
}
function clashFor(familyId, { date, start_time, end_time, excludeTaskId, excludeEventId }) {
  const clashes = [];
  for (const t of q('SELECT * FROM tasks WHERE family_id=? AND (date=? OR (recurring=? AND strftime(\'%w\', date)=strftime(\'%w\', ?)))', familyId, date, 'weekly', date)) {
    if (excludeTaskId && t.id === excludeTaskId) continue;
    if (overlap(start_time, end_time, t.start_time, t.end_time)) clashes.push({ type: 'task', id: t.id, title: t.title, start_time: t.start_time, end_time: t.end_time });
  }
  for (const e of q('SELECT * FROM events WHERE family_id=? AND date=?', familyId, date)) {
    if (excludeEventId && e.id === excludeEventId) continue;
    if (overlap(start_time, end_time, e.start_time, e.end_time)) clashes.push({ type: 'event', id: e.id, title: e.title, start_time: e.start_time, end_time: e.end_time });
  }
  return clashes;
}
// Expand recurring weekly tasks into concrete occurrences for a date range.
function tasksForRange(familyId, from, to) {
  const out = [];
  const rows = q('SELECT * FROM tasks WHERE family_id=? AND ((recurring=? AND date<=?) OR (recurring=? AND date BETWEEN ? AND ?))', familyId, 'weekly', to, 'once', from, to);
  for (const t of rows) {
    if (t.recurring === 'once') { out.push({ ...t, occurrence_date: t.date }); continue; }
    // weekly: every date in range with same weekday as original, on/after original date
    const wd = new Date(t.date + 'T12:00:00').getDay();
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (new Date(d + 'T12:00:00').getDay() === wd && d >= t.date) out.push({ ...t, occurrence_date: d });
    }
  }
  return out.sort((a, b) => (a.occurrence_date + a.start_time).localeCompare(b.occurrence_date + b.start_time));
}
function workload(familyId, weekStartDate) {
  const members = q('SELECT * FROM members WHERE family_id=? AND carer_role IN (\'primary\',\'secondary\')', familyId);
  const primary = members.find(m => m.carer_role === 'primary');
  const secondary = members.find(m => m.carer_role === 'secondary');
  if (!primary || !secondary) return { ready: false, primary: primary || null, secondary: secondary || null, primaryMinutes: 0, secondaryMinutes: 0, totalMinutes: 0 };
  const from = weekStartDate, to = addDays(weekStartDate, 6);
  let p = 0, s = 0;
  for (const t of tasksForRange(familyId, from, to)) {
    if (t.category === 'Work' || t.category === 'Personal') continue; // never count toward balance
    const dur = Math.max(0, minutes(t.end_time) - minutes(t.start_time));
    if (t.member_id === primary.id) p += dur;
    if (t.member_id === secondary.id) s += dur;
  }
  return { ready: true, primary, secondary, primaryMinutes: p, secondaryMinutes: s, totalMinutes: p + s };
}

// ---------- auth ----------
app.post('/api/auth/signup', (req, res) => {
  const { familyName, name, email, password } = req.body || {};
  if (!familyName || !name || !email || !password) return res.status(400).json({ error: 'Family name, your name, email and password are required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (get('SELECT id FROM users WHERE email=?', String(email).toLowerCase())) return res.status(400).json({ error: 'That email is already registered — try signing in' });
  const f = run('INSERT INTO families (name) VALUES (?)', familyName);
  const hash = bcrypt.hashSync(password, 10);
  const u = run('INSERT INTO users (family_id,name,email,password_hash) VALUES (?,?,?,?)', f.lastInsertRowid, name, String(email).toLowerCase(), hash);
  settingsSet(f.lastInsertRowid, 'weekly_budget_cents', '18000');
  settingsSet(f.lastInsertRowid, 'location', 'Wollert, VIC');
  const token = jwt.sign({ userId: u.lastInsertRowid, familyId: f.lastInsertRowid, name }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, familyId: f.lastInsertRowid, familyName, name });
});
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const u = get('SELECT * FROM users WHERE email=?', String(email || '').toLowerCase());
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) return res.status(401).json({ error: 'Email or password did not match' });
  const fam = get('SELECT * FROM families WHERE id=?', u.family_id);
  const token = jwt.sign({ userId: u.id, familyId: u.family_id, name: u.name }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, familyId: u.family_id, familyName: fam ? fam.name : '', name: u.name });
});
app.get('/api/auth/me', auth, (req, res) => {
  const fam = get('SELECT * FROM families WHERE id=?', fid(req));
  res.json({ userId: req.userId, familyId: fid(req), name: req.userName, familyName: fam ? fam.name : '', appName: APP_NAME });
});
app.post('/api/auth/invite', auth, (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (get('SELECT id FROM users WHERE email=?', String(email).toLowerCase())) return res.status(400).json({ error: 'That email is already registered' });
  const hash = bcrypt.hashSync(password, 10);
  const u = run('INSERT INTO users (family_id,name,email,password_hash) VALUES (?,?,?,?)', fid(req), name, String(email).toLowerCase(), hash);
  res.status(201).json({ id: u.lastInsertRowid, name, email: String(email).toLowerCase() });
});
app.get('/api/auth/users', auth, (req, res) => {
  res.json(q('SELECT id,name,email,created_at FROM users WHERE family_id=? ORDER BY id', fid(req)));
});

// ---------- generic CRUD helper (family-scoped) ----------
function crud(table, fields, opts = {}) {
  const router = express.Router();
  router.use(auth);
  router.get('/', (req, res) => {
    let rows = q(`SELECT * FROM ${table} WHERE family_id=? ORDER BY ${opts.order || 'id'}`, fid(req));
    if (opts.list) rows = opts.list(rows, req);
    res.json(rows);
  });
  router.post('/', (req, res) => {
    const b = req.body || {};
    if (opts.validate) { const err = opts.validate(b, fid(req)); if (err) return res.status(400).json({ error: err }); }
    if (opts.beforeCreate) opts.beforeCreate(b, fid(req));
    const cols = fields.filter(f => b[f] !== undefined);
    const vals = cols.map(f => b[f]);
    const r = run(`INSERT INTO ${table} (family_id,${cols.join(',')}) VALUES (?,${cols.map(() => '?').join(',')})`, fid(req), ...vals);
    const row = get(`SELECT * FROM ${table} WHERE id=? AND family_id=?`, r.lastInsertRowid, fid(req));
    res.status(201).json(row);
  });
  router.put('/:id', (req, res) => {
    const existing = get(`SELECT * FROM ${table} WHERE id=? AND family_id=?`, req.params.id, fid(req));
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const b = { ...existing, ...(req.body || {}) };
    if (opts.validate) { const err = opts.validate(b, fid(req), Number(req.params.id)); if (err) return res.status(400).json({ error: err }); }
    if (opts.beforeCreate) opts.beforeCreate(b, fid(req), Number(req.params.id));
    const cols = fields.filter(f => (req.body || {})[f] !== undefined);
    if (cols.length) run(`UPDATE ${table} SET ${cols.map(f => `${f}=?`).join(',')} WHERE id=? AND family_id=?`, ...cols.map(f => b[f]), req.params.id, fid(req));
    res.json(get(`SELECT * FROM ${table} WHERE id=? AND family_id=?`, req.params.id, fid(req)));
  });
  router.delete('/:id', (req, res) => {
    const r = run(`DELETE FROM ${table} WHERE id=? AND family_id=?`, req.params.id, fid(req));
    if (r.changes === 0) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  });
  return router;
}
const reqFields = (b, list) => { for (const f of list) if (!b[f]) return `Missing ${f}`; return null; };

// Members — carer-role rules enforced here.
app.use('/api/members', crud('members', ['name', 'relationship', 'dob', 'about', 'type', 'carer_role', 'color_index'], {
  order: 'id',
  validate: (b) => {
    if (!b.name) return 'Name is required';
    if (b.type === 'child' && b.carer_role) return 'Children cannot hold a carer role';
    if (b.carer_role && !['primary', 'secondary'].includes(b.carer_role)) return 'Carer role must be Primary or Secondary';
    return null;
  },
  beforeCreate: (b, familyId, excludeId) => {
    // Only one of each carer role: choosing a role moves it from whoever held it.
    if (b.carer_role) {
      run('UPDATE members SET carer_role=\'\' WHERE family_id=? AND carer_role=? AND id<>?', familyId, b.carer_role, excludeId || -1);
    }
    if (b.color_index === undefined || b.color_index === null) {
      const n = get('SELECT COUNT(*) c FROM members WHERE family_id=?', familyId).c;
      b.color_index = n % CARER_COLOURS.length;
    }
  },
  list: (rows) => rows.map(r => ({ ...r, colour: colourFor(r) })),
}));
// Tasks
app.use('/api/tasks', crud('tasks', ['title', 'category', 'member_id', 'date', 'start_time', 'end_time', 'recurring', 'notes'], {
  order: 'date, start_time',
  validate: (b) => {
    const e = reqFields(b, ['title', 'date', 'start_time', 'end_time']); if (e) return e;
    if (minutes(b.end_time) <= minutes(b.start_time)) return 'End time must be after start time';
    return null;
  },
}));
app.get('/api/tasks/range', auth, (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) return res.status(400).json({ error: 'from and to dates are required' });
  res.json(tasksForRange(fid(req), from, to));
});
app.post('/api/tasks/:id/clashes', auth, (req, res) => {
  const t = get('SELECT * FROM tasks WHERE id=? AND family_id=?', req.params.id, fid(req));
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json(clashFor(fid(req), { date: t.date, start_time: t.start_time, end_time: t.end_time, excludeTaskId: t.id }));
});
// Events
app.use('/api/events', crud('events', ['title', 'event_type', 'date', 'start_time', 'end_time', 'who', 'location', 'notes'], {
  order: 'date, start_time',
  validate: (b) => {
    const e = reqFields(b, ['title', 'date', 'start_time', 'end_time']); if (e) return e;
    if (minutes(b.end_time) <= minutes(b.start_time)) return 'End time must be after start time';
    return null;
  },
}));
// Trips, To-dos, Meals, Grocery, Health, Birthdays
app.use('/api/trips', crud('trips', ['name', 'destination', 'start_date', 'end_date', 'who'], {
  order: 'start_date',
  validate: (b) => reqFields(b, ['name', 'destination', 'start_date', 'end_date']),
}));
app.use('/api/todos', crud('todos', ['title', 'due_date', 'owner_member_id', 'done'], {
  order: 'done, due_date',
  validate: (b) => reqFields(b, ['title']),
}));
app.use('/api/meals', crud('meals', ['date', 'meal_type', 'title', 'prep_minutes', 'cook_minutes', 'notes'], {
  order: 'date',
  validate: (b) => {
    const e = reqFields(b, ['date', 'meal_type', 'title']); if (e) return e;
    if ((Number(b.prep_minutes || 0) + Number(b.cook_minutes || 0)) > 15) return 'Quick recipes only: prep + cook must be 15 minutes or less combined';
    return null;
  },
}));
app.use('/api/grocery', crud('grocery_items', ['name', 'aisle', 'price_cents', 'qty', 'meal_id', 'checked'], {
  order: 'aisle, name',
  validate: (b) => reqFields(b, ['name']),
}));
app.use('/api/health', crud('health_records', ['member_id', 'title', 'record_date', 'record_type', 'notes'], {
  order: 'record_date DESC',
  validate: (b) => reqFields(b, ['member_id', 'title', 'record_date']),
}));
app.use('/api/birthdays', crud('birthdays', ['name', 'month_day', 'member_id'], {
  order: 'month_day',
  validate: (b) => {
    const e = reqFields(b, ['name', 'month_day']); if (e) return e;
    if (!/^\d{2}-\d{2}$/.test(b.month_day)) return 'Birthday must be MM-DD';
    return null;
  },
}));

// ---------- dashboard / settings ----------
app.get('/api/dashboard', auth, (req, res) => {
  const familyId = fid(req);
  const today = req.query.date || isoDate(new Date());
  const ws = weekStart(today);
  const members = memberMap(familyId);
  const tasksToday = tasksForRange(familyId, today, today);
  const eventsToday = q('SELECT * FROM events WHERE family_id=? AND date=? ORDER BY start_time', familyId, today);
  const todosToday = q('SELECT * FROM todos WHERE family_id=? AND done=0 AND due_date=? ORDER BY id', familyId, today);
  const trips = q('SELECT * FROM trips WHERE family_id=? AND end_date>=? ORDER BY start_date', familyId, today);
  const mealsToday = q('SELECT * FROM meals WHERE family_id=? AND date=? ORDER BY meal_type', familyId, today);
  const upcomingBirthdays = q('SELECT * FROM birthdays WHERE family_id=? ORDER BY month_day', familyId);
  // Up next: next items today from now (or from start of day) — tasks, events, todos, trips starting today
  const now = new Date(); const nowMin = now.getHours() * 60 + now.getMinutes();
  const items = [];
  for (const t of tasksToday) items.push({ kind: 'task', id: t.id, title: t.title, category: t.category, start: t.start_time, end: t.end_time, member_id: t.member_id, sort: minutes(t.start_time) });
  for (const e of eventsToday) items.push({ kind: 'event', id: e.id, title: e.title, category: 'Events', start: e.start_time, end: e.end_time, member_id: null, sort: minutes(e.start_time) });
  for (const td of todosToday) items.push({ kind: 'todo', id: td.id, title: td.title, category: 'To-do', start: '', end: '', member_id: td.owner_member_id, sort: 9999 });
  const onNow = items.filter(i => i.start && minutes(i.start) <= nowMin && (!i.end || minutes(i.end) > nowMin));
  const upNext = items.filter(i => !i.start || minutes(i.start) > nowMin).sort((a, b) => a.sort - b.sort).slice(0, 3);
  const budgetCents = Number(settingsGet(familyId, 'weekly_budget_cents', '18000'));
  const groceryTotal = get('SELECT COALESCE(SUM(price_cents*qty),0) total FROM grocery_items WHERE family_id=? AND checked=0', familyId).total;
  res.json({
    appName: APP_NAME, today, weekStart: ws,
    members: Object.values(members).map(m => ({ ...m, colour: colourFor(m) })),
    workload: workload(familyId, ws),
    onNow, upNext,
    mealsToday, trips, upcomingBirthdays,
    grocery: { budgetCents, totalCents: groceryTotal },
    location: settingsGet(familyId, 'location', 'Wollert, VIC'),
  });
});
app.get('/api/settings', auth, (req, res) => {
  const rows = q('SELECT "key" AS key, value FROM settings WHERE family_id=?', fid(req));
  const out = {}; for (const r of rows) out[r.key] = r.value;
  res.json(out);
});
app.put('/api/settings', auth, (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) settingsSet(fid(req), k, v);
  res.json({ ok: true });
});
app.get('/api/status', (req, res) => res.json({ ok: true, app: APP_NAME, version: '0.1.0' }));
// .ics import (manual, Stage 1) — simple VEVENT parser, creates events.
app.post('/api/import/ics', auth, (req, res) => {
  const text = String((req.body || {}).ics || '');
  if (!text.includes('BEGIN:VEVENT')) return res.status(400).json({ error: 'No calendar events found in that file' });
  const blocks = text.split('BEGIN:VEVENT').slice(1);
  let imported = 0;
  for (const b of blocks) {
    const getF = (name) => { const m = b.match(new RegExp(`^${name}[;:][^\\n]*`, 'm')); return m ? m[0].split(/[:;]/).pop().trim() : ''; };
    const summary = (b.match(/^SUMMARY:(.*)$/m) || [])[1] || 'Imported event';
    const dtstart = (b.match(/^DTSTART[^:]*:(.*)$/m) || [])[1] || '';
    const dtend = (b.match(/^DTEND[^:]*:(.*)$/m) || [])[1] || dtstart;
    const loc = (b.match(/^LOCATION:(.*)$/m) || [])[1] || '';
    const date = dtstart.slice(0, 8); if (date.length !== 8) continue;
    const d = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
    const st = dtstart.length >= 13 ? `${dtstart.slice(9, 11)}:${dtstart.slice(11, 13)}` : '09:00';
    const en = dtend.length >= 13 ? `${dtend.slice(9, 11)}:${dtend.slice(11, 13)}` : '10:00';
    run('INSERT INTO events (family_id,title,event_type,date,start_time,end_time,location) VALUES (?,?,?,?,?,?,?)', fid(req), summary.trim(), 'Imported', d, st, en, loc.trim());
    imported++;
  }
  res.json({ imported });
});

// SPA fallback
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`${APP_NAME} listening on http://localhost:${PORT}`));
module.exports = { app, db };
