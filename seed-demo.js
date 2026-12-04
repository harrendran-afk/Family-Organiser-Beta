// Demo-family seed — OPTIONAL, off by default. Run: node seed-demo.js
// Creates a generic demo family (NOT Harry's family — no personal data).
// Login: demo@family.test / Demo1234!
'use strict';
const bcrypt = require('bcryptjs');
const { DatabaseSync } = require('node:sqlite');
const path = require('path'); const fs = require('fs');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'family-organiser.db'));
const today = new Date();
const iso = d => d.toISOString().slice(0, 10);
const monday = (() => { const d = new Date(today); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d; })();
const day = n => iso(new Date(monday.getTime() + n * 864e5));
if (db.prepare('SELECT id FROM users WHERE email=?').get('demo@family.test')) { console.log('Demo family already exists — skipping.'); process.exit(0); }
const f = db.prepare('INSERT INTO families (name) VALUES (?)').run('Demo Family');
const fid = f.lastInsertRowid;
db.prepare('INSERT INTO users (family_id,name,email,password_hash) VALUES (?,?,?,?)').run(fid, 'Alex Demo', 'demo@family.test', bcrypt.hashSync('Demo1234!', 10));
db.prepare('INSERT INTO settings (family_id,"key",value) VALUES (?,?,?)').run(fid, 'weekly_budget_cents', '18000');
db.prepare('INSERT INTO settings (family_id,"key",value) VALUES (?,?,?)').run(fid, 'location', 'Wollert, VIC');
const insM = db.prepare('INSERT INTO members (family_id,name,relationship,dob,about,type,carer_role,color_index) VALUES (?,?,?,?,?,?,?,?)');
const a = insM.run(fid, 'Alex', 'Parent', '1990-05-10', 'Likes easy weeknight cooking.', 'adult', 'primary', 0).lastInsertRowid;
const b = insM.run(fid, 'Sam', 'Parent', '1992-08-22', 'Prefers mornings.', 'adult', 'secondary', 1).lastInsertRowid;
const c = insM.run(fid, 'Mia', 'Daughter', '2024-03-14', 'Loves swimming.', 'child', '', 2).lastInsertRowid;
const insT = db.prepare('INSERT INTO tasks (family_id,title,category,member_id,date,start_time,end_time,recurring) VALUES (?,?,?,?,?,?,?,?)');
insT.run(fid, 'Daycare drop-off', 'Childcare', a, day(0), '08:30', '09:00', 'weekly');
insT.run(fid, 'Daycare pick-up', 'Childcare', b, day(0), '17:30', '18:00', 'weekly');
insT.run(fid, 'Laundry', 'Chores', b, day(1), '19:00', '19:30', 'weekly');
insT.run(fid, 'Work', 'Work', a, day(0), '09:00', '17:30', 'weekly');
insT.run(fid, 'Work', 'Work', b, day(0), '08:00', '16:00', 'weekly');
db.prepare('INSERT INTO events (family_id,title,event_type,date,start_time,end_time,location) VALUES (?,?,?,?,?,?,?)').run(fid, 'Swimming lesson', 'Sport', day(2), '16:00', '16:45', 'Local pool');
db.prepare('INSERT INTO trips (family_id,name,destination,start_date,end_date) VALUES (?,?,?,?,?)').run(fid, 'Beach weekend', 'Phillip Island, VIC', day(5), day(6));
db.prepare('INSERT INTO todos (family_id,title,due_date) VALUES (?,?,?)').run(fid, 'Buy birthday present', day(3));
db.prepare('INSERT INTO meals (family_id,date,meal_type,title,prep_minutes,cook_minutes) VALUES (?,?,?,?,?,?)').run(fid, iso(today), 'dinner', 'Pasta with tomato sauce', 5, 10);
db.prepare('INSERT INTO grocery_items (family_id,name,aisle,price_cents,qty) VALUES (?,?,?,?,?)').run(fid, 'Pasta', 'Pantry', 250, 1);
db.prepare('INSERT INTO grocery_items (family_id,name,aisle,price_cents,qty) VALUES (?,?,?,?,?)').run(fid, 'Tomatoes', 'Produce', 400, 4);
db.prepare('INSERT INTO birthdays (family_id,name,month_day) VALUES (?,?,?)').run(fid, 'Mia', '03-14');
console.log('Demo family created. Sign in at http://localhost:3000 as demo@family.test / Demo1234!');
