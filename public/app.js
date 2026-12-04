/* Family Organiser — Beta (Stage 1) — vanilla SPA, no build step. */
'use strict';
const API = '/api';
let token = localStorage.getItem('fo_token') || '';
let me = null, state = { view: 'dashboard', weekDate: todayStr(), monthDate: todayStr(), day: todayStr(), showForecast: false };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function todayStr(d = new Date()) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function addDaysStr(s, n) { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return todayStr(d); }
function mondayOf(s) { const d = new Date(s + 'T12:00:00'); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return todayStr(d); }
function fmtDate(s) { return new Date(s + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); }
function mins(t) { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; }
function money(c) { return '$' + (c / 100).toFixed(2); }
async function api(path, opts = {}) {
  const r = await fetch(API + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opts.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const NAV = [['dashboard', '🏠 Home'], ['week', '📅 Week'], ['meals', '🍽 Meals'], ['trips', '✈️ Trips'], ['todos', '✓ To-do'], ['health', '❤️ Health'], ['events', '🎉 Events'], ['family', '👨‍👩‍👧 Family'], ['birthdays', '🎂 Birthdays'], ['wear', '👕 What to wear'], ['settings', '⚙️ Settings']];
function renderNav() {
  $('#nav').hidden = !me; $('#logout-btn').hidden = !me;
  $('#family-name').textContent = me ? me.familyName : '';
  $('#nav').innerHTML = NAV.map(([v, l]) => `<button data-view="${v}" class="${state.view === v ? 'active' : ''}">${l}</button>`).join('');
  $('#nav').querySelectorAll('button').forEach(b => b.onclick = () => { state.view = b.dataset.view; render(); });
}
async function render() {
  renderNav();
  const main = $('#main');
  if (!me) { main.innerHTML = authHtml(); bindAuth(); return; }
  try {
    if (state.view === 'dashboard') main.innerHTML = await dashboardHtml();
    else if (state.view === 'week') main.innerHTML = await weekHtml();
    else if (state.view === 'meals') main.innerHTML = await mealsHtml();
    else if (state.view === 'trips') main.innerHTML = await tripsHtml();
    else if (state.view === 'todos') main.innerHTML = await todosHtml();
    else if (state.view === 'health') main.innerHTML = await healthHtml();
    else if (state.view === 'events') main.innerHTML = await eventsHtml();
    else if (state.view === 'family') main.innerHTML = await familyHtml();
    else if (state.view === 'birthdays') main.innerHTML = await birthdaysHtml();
    else if (state.view === 'wear') main.innerHTML = await wearHtml();
    else if (state.view === 'settings') main.innerHTML = await settingsHtml();
    bindCommon();
  } catch (e) { main.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}
function bindCommon() {
  document.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { state.view = b.dataset.goto; if (b.dataset.day) state.day = b.dataset.day; render(); });
  const wf = $('#weather-toggle'); if (wf) wf.onclick = () => { state.showForecast = !state.showForecast; render(); };
}
/* ---------- auth ---------- */
function authHtml() {
  return `<div class="card"><h1>${esc(APP_NAME)}</h1><p class="muted">One account per family. Each family sees only its own data.</p>
  <div id="auth-err"></div>
  <label>Email</label><input id="auth-email" type="email" placeholder="you@example.com">
  <label>Password</label><input id="auth-pass" type="password" placeholder="At least 8 characters">
  <div id="signup-fields" hidden><label>Your name</label><input id="auth-name" placeholder="Your first name"><label>Family name</label><input id="auth-family" placeholder="e.g. The Smith Family"></div>
  <div class="row"><button class="btn" id="auth-submit">Sign in</button><button class="btn secondary" id="auth-mode">Create a family account</button></div>
  <p class="small">Stage 1 beta — no payments. Demo data: run <code>node seed-demo.js</code> on the server, then sign in as demo@family.test / Demo1234!</p></div>`;
}
function bindAuth() {
  let mode = 'login';
  $('#auth-mode').onclick = () => { mode = mode === 'login' ? 'signup' : 'login'; $('#signup-fields').hidden = mode === 'login'; $('#auth-submit').textContent = mode === 'login' ? 'Sign in' : 'Create account'; $('#auth-mode').textContent = mode === 'login' ? 'Create a family account' : 'Back to sign in'; };
  $('#auth-submit').onclick = async () => {
    try {
      const body = { email: $('#auth-email').value.trim(), password: $('#auth-pass').value };
      if (mode === 'signup') { body.name = $('#auth-name').value.trim(); body.familyName = $('#auth-family').value.trim(); }
      const d = await api(mode === 'login' ? '/auth/login' : '/auth/signup', { method: 'POST', body: JSON.stringify(body) });
      token = d.token; localStorage.setItem('fo_token', token); me = await api('/auth/me'); state.view = 'dashboard'; render();
    } catch (e) { $('#auth-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };
}
$('#logout-btn').onclick = () => { token = ''; localStorage.removeItem('fo_token'); me = null; render(); };
/* ---------- weather (Open-Meteo, client-side, cached 1h) ---------- */
const WOLLERT = { lat: -37.606, lon: 145.023, name: 'Wollert, VIC' };
let weatherCache = null;
async function getWeather() {
  if (weatherCache && Date.now() - weatherCache.at < 3600e3) return weatherCache.data;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${WOLLERT.lat}&longitude=${WOLLERT.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max&current=temperature_2m,weather_code&timezone=Australia%2FSydney&forecast_days=8`;
  try { const r = await fetch(url); const d = await r.json(); weatherCache = { at: Date.now(), data: d }; return d; } catch { return null; }
}
function uvDot(uv) { const c = uv >= 8 ? '#dc2626' : uv >= 5 ? '#f59e0b' : uv >= 3 ? '#eab308' : '#22c55e'; return `<span class="dot" style="background:${c}" title="UV ${uv}"></span>`; }
function weatherLineHtml(w, dateStr) {
  if (!w || !w.daily) return `<div class="muted">Weather unavailable</div>`;
  const hour = new Date().getHours();
  const after9 = hour >= 21;
  const idx = w.daily.time.findIndex(t => t === dateStr);
  const showDate = after9 ? addDaysStr(dateStr, 1) : dateStr;
  const i = w.daily.time.findIndex(t => t === showDate);
  if (i < 0) return `<div class="muted">Weather unavailable</div>`;
  const label = after9 ? 'Tomorrow' : 'Today';
  return `<div class="weather" id="weather-toggle">${label} · ${WOLLERT.name} · ${Math.round(w.daily.temperature_2m_min[i])}–${Math.round(w.daily.temperature_2m_max[i])}°C ${uvDot(w.daily.uv_index_max[i])} UV ${w.daily.uv_index_max[i]} · ${w.daily.precipitation_probability_max[i] ?? 0}% rain ${after9 ? '' : '· now ' + Math.round(w.current?.temperature_2m ?? 0) + '°C'} <span class="small">(tap for week)</span></div>`;
}
function forecastHtml(w) {
  if (!w || !w.daily) return '';
  return w.daily.time.slice(0, 7).map((t, i) => {
    const tag = t === todayStr() ? 'Today' : t === addDaysStr(todayStr(), 1) ? 'Tomorrow' : '';
    return `<div class="forecast-row"><span>${fmtDate(t)} ${tag ? `<b>${tag}</b>` : ''}</span><span>${Math.round(w.daily.temperature_2m_min[i])}–${Math.round(w.daily.temperature_2m_max[i])}°C · UV ${w.daily.uv_index_max[i]} ${uvDot(w.daily.uv_index_max[i])} · ${w.daily.precipitation_probability_max[i] ?? 0}% rain</span></div>`;
  }).join('');
}
/* ---------- dashboard ---------- */
function initials(name) { return name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function memberDisc(members, id) { const m = members.find(x => x.id === id); if (!m) return ''; return `<span class="disc" style="background:${m.colour}" title="${esc(m.name)}">${initials(m.name)}</span>`; }
async function dashboardHtml() {
  const d = await api('/dashboard?date=' + todayStr());
  const w = await getWeather();
  const hour = new Date().getHours();
  const dinner = d.mealsToday.find(m => m.meal_type === 'dinner'), lunch = d.mealsToday.find(m => m.meal_type === 'lunch');
  let mealLine = 'No meal planned today';
  if (hour < 13 && lunch) mealLine = `Lunch: ${esc(lunch.title)}`;
  else if (hour < 19 && dinner) mealLine = `Tonight: ${esc(dinner.title)}`;
  else if (dinner) mealLine = `Next meal: ${esc(dinner.title)}`;
  else if (lunch) mealLine = `Next meal: ${esc(lunch.title)}`;
  const wl = d.workload;
  const bal = wl.ready ? (() => { const tot = wl.totalMinutes || 1; const pPct = Math.round(wl.primaryMinutes / tot * 100); return `<div class="balance"><div style="width:${pPct}%;background:${wl.primary.colour}"></div><div style="width:${100 - pPct}%;background:${wl.secondary.colour}"></div></div><div class="small">${esc(wl.primary.name)} ${Math.round(wl.primaryMinutes / 60 * 10) / 10}h · ${esc(wl.secondary.name)} ${Math.round(wl.secondaryMinutes / 60 * 10) / 10}h — Weekly workload balance (primary vs secondary carer, Work & Personal excluded)</div>`; })()
    : `<p class="muted">Set a Primary carer and a Secondary carer in Family to see your Weekly workload balance.</p><button class="btn secondary" data-goto="family">Set carer roles</button>`;
  const tripsLine = d.trips.length ? `Trip: ${esc(d.trips[0].name)} — ${esc(d.trips[0].destination)} (${d.trips[0].start_date} to ${d.trips[0].end_date})` : 'No trips coming up';
  const nextEvent = d.upNext.find(i => i.kind === 'event');
  const itemRow = (i) => `<div class="item"><span class="chip cat-${i.category}">${esc(i.category)}</span><span>${esc(i.title)}</span><span class="muted">${i.start ? i.start + (i.end ? '–' + i.end : '') : ''}</span><span class="spacer"></span>${memberDisc(d.members, i.member_id)}</div>`;
  return `
  <div class="card"><div class="row"><h1>Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}</h1><span class="spacer"></span><span class="muted">${fmtDate(todayStr())}</span></div>
  ${weatherLineHtml(w, todayStr())}${state.showForecast ? forecastHtml(w) : ''}
  <div class="row" style="margin-top:8px"><button class="btn secondary" data-goto="wear">👕 What to wear</button><button class="btn secondary" data-goto="week">📅 This week</button></div></div>
  <div class="hero"><b>On now</b>${d.onNow.length ? d.onNow.map(itemRow).join('') : '<p class="muted">Nothing on right now.</p>'}
  <b>Up next</b><div class="upnext">${d.upNext.length ? d.upNext.map(itemRow).join('') : '<p class="muted">Nothing else today.</p>'}</div></div>
  <div class="card"><div class="row"><button class="btn secondary" data-goto="week">‹ Prev week</button><b>This week</b><button class="btn secondary" data-goto="week">Next week ›</button></div>${bal}</div>
  <div class="card"><div class="item"><span>✈️</span><span>${tripsLine}</span></div><div class="item"><span>🍽</span><span>${mealLine}</span></div><div class="item"><span>🎉</span><span>${nextEvent ? 'Event: ' + esc(nextEvent.title) + ' ' + nextEvent.start : 'No event next'}</span></div></div>
  <div class="card"><h2>Tools</h2><div class="tiles">${NAV.filter(([v]) => !['dashboard', 'settings'].includes(v)).map(([v, l]) => `<button class="tile" data-goto="${v}">${l}</button>`).join('')}</div></div>`;
}
/* ---------- week / month ---------- */
async function weekHtml() {
  const ws = mondayOf(state.weekDate);
  const from = ws, to = addDaysStr(ws, 6);
  const tasks = await api(`/tasks/range?from=${from}&to=${to}`);
  const events = await api('/events');
  const trips = await api('/trips');
  const todos = await api('/todos');
  const members = await api('/members');
  const days = Array.from({ length: 7 }, (_, i) => addDaysStr(ws, i));
  const sel = state.day >= from && state.day <= to ? state.day : (todayStr() >= from && todayStr() <= to ? todayStr() : ws);
  const dayTasks = tasks.filter(t => t.occurrence_date === sel);
  const dayEvents = events.filter(e => e.date === sel);
  const dayTrips = trips.filter(t => sel >= t.start_date && sel <= t.end_date);
  const dayTodos = todos.filter(t => t.due_date === sel);
  const catClass = c => 'cat-' + c;
  // time bar 6:00–21:00, 60px/hour
  const startMin = 360, pxPerMin = 1;
  const blocks = [...dayTasks.map(t => ({ ...t, kind: 'task' })), ...dayEvents.map(e => ({ ...e, kind: 'event', category: 'Events' }))];
  // column layout for overlaps
  const cols = []; blocks.forEach(b => { let c = cols.findIndex(col => !col.some(x => mins(b.start_time) < mins(x.end_time) && mins(x.start_time) < mins(b.end_time))); if (c < 0) { cols.push([b]); c = cols.length - 1; } else cols[c].push(b); b._col = c; });
  const nCols = Math.max(1, cols.length);
  const nowMin = mins(new Date().getHours() + ':' + new Date().getMinutes());
  const isToday = sel === todayStr();
  const monthMode = state.viewMode === 'month';
  let monthGrid = '';
  if (monthMode) {
    const mDate = new Date(state.monthDate + 'T12:00:00'); const y = mDate.getFullYear(), mo = mDate.getMonth();
    const first = new Date(y, mo, 1); const startCell = addDaysStr(todayStr(first), -((first.getDay() + 6) % 7));
    const cells = Array.from({ length: 42 }, (_, i) => addDaysStr(startCell, i));
    const allTasks = await api(`/tasks/range?from=${cells[0]}&to=${cells[41]}`);
    monthGrid = `<div class="monthgrid">${cells.map(c => {
      const items = [...allTasks.filter(t => t.occurrence_date === c), ...events.filter(e => e.date === c)];
      const m = members.find(x => x.id === items[0]?.member_id);
      return `<div class="monthcell ${c.slice(0, 7) !== state.monthDate.slice(0, 7) ? 'dim' : ''} ${c === todayStr() ? 'today' : ''}" data-day="${c}"><b>${Number(c.slice(8))}</b>${items.slice(0, 3).map(it => `<span class="monthchip" style="background:${it.kind === 'event' || it.category === 'Events' ? '#334155' : (members.find(x => x.id === it.member_id)?.colour || '#64748b')}">${esc(it.title)}</span>`).join('')}${items.length > 3 ? `<span class="small">+${items.length - 3} more</span>` : ''}</div>`;
    }).join('')}</div>`;
  }
  return `<div class="card"><div class="row"><button class="btn secondary" id="view-week">Week</button><button class="btn secondary" id="view-month">Month</button><span class="spacer"></span><button class="btn" id="add-task-btn">+ Add task</button></div>
  ${monthMode ? `<div class="row"><button class="btn secondary" id="month-prev">‹</button><b>${new Date(state.monthDate + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b><button class="btn secondary" id="month-next">›</button><button class="btn secondary" id="month-today">Back to this month</button></div>${monthGrid}`
    : `<div class="row"><button class="btn secondary" id="week-prev">‹ Prev</button><b>${fmtDate(ws)} – ${fmtDate(to)}</b><button class="btn secondary" id="week-next">Next ›</button></div>
  <div class="tabs">${days.map(d => `<button data-day="${d}" class="${d === sel ? 'active' : ''}">${fmtDate(d)}${d === todayStr() ? ' • Today' : ''} (${tasks.filter(t => t.occurrence_date === d).length + events.filter(e => e.date === d).length})</button>`).join('')}</div>
  ${dayTrips.map(t => `<div class="banner">✈️ ${esc(t.name)} — ${esc(t.destination)} <a href="https://www.google.com/maps/search/${encodeURIComponent(t.destination)}" target="_blank" rel="noopener">Map</a></div>`).join('')}
  <div class="timebar">${Array.from({ length: 16 }, (_, i) => `<div class="hour"><span>${String(6 + i).padStart(2, '0')}:00</span></div>`).join('')}
  ${blocks.map(b => { const top = (mins(b.start_time) - startMin) * pxPerMin; const h = Math.max(24, (mins(b.end_time) - mins(b.start_time)) * pxPerMin); const m = members.find(x => x.id === b.member_id); const bg = b.kind === 'event' ? '#e2e8f0' : (m ? m.colour + '33' : '#f1f5f9'); return `<div class="taskblock" data-edit-task="${b.kind === 'task' ? b.id : ''}" data-edit-event="${b.kind === 'event' ? b.id : ''}" style="top:${top}px;height:${h}px;left:${(b._col / nCols) * 100}%;width:${100 / nCols - 1}%;background:${bg};border-left:4px solid ${b.kind === 'event' ? '#334155' : (m?.colour || '#64748b')}"><b>${esc(b.title)}</b><br><span class="small">${b.start_time}–${b.end_time}</span> <span class="chip ${catClass(b.category)}">${esc(b.category)}</span></div>`; }).join('')}
  ${isToday && nowMin >= startMin && nowMin <= 1260 ? `<div class="nowline" style="top:${(nowMin - startMin) * pxPerMin}px"></div>` : ''}</div>
  <h3>To-dos for ${fmtDate(sel)}</h3>${dayTodos.length ? dayTodos.map(t => `<div class="item"><input type="checkbox" data-todo="${t.id}" ${t.done ? 'checked' : ''} style="width:auto"><span style="${t.done ? 'text-decoration:line-through' : ''}">${esc(t.title)}</span></div>`).join('') : '<p class="muted">No to-dos due this day.</p>'}
  <h3>Tasks</h3>${dayTasks.map(t => `<div class="item"><span class="chip ${catClass(t.category)}">${esc(t.category)}</span><span>${esc(t.title)} · ${t.start_time}–${t.end_time}${t.recurring === 'weekly' ? ' · weekly' : ''}</span><span class="spacer"></span>${memberDisc(members, t.member_id)}<button class="btn secondary" data-edit-task="${t.id}">Edit</button></div>`).join('') || '<p class="muted">No tasks this day.</p>'}
  <h3>Events</h3>${dayEvents.map(e => `<div class="item"><span>${esc(e.title)} · ${e.start_time}–${e.end_time}</span><span class="spacer"></span><button class="btn secondary" data-edit-event="${e.id}">Edit</button></div>`).join('') || '<p class="muted">No events this day.</p>'}`}</div>
  <div id="task-form"></div>`;
}
/* ---------- forms ---------- */
function taskFormHtml(prefill = {}) {
  const d = prefill.date || state.day || todayStr();
  const wd = new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long' });
  return `<div class="card"><h2>${prefill.id ? 'Edit task' : 'Add task'}</h2><div id="task-err"></div>
  <label>Title</label><input id="tf-title" value="${esc(prefill.title || '')}">
  <label>Category</label><select id="tf-cat">${['Childcare', 'Chores', 'Events', 'Personal', 'Work'].map(c => `<option ${prefill.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
  <div class="grid2"><div><label>Date</label><input id="tf-date" type="date" value="${d}"></div><div><label>Day</label><select id="tf-day">${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(x => `<option ${wd === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
  <div class="grid2"><div><label>Start</label><input id="tf-start" type="time" value="${prefill.start_time || '09:00'}"></div><div><label>End</label><input id="tf-end" type="time" value="${prefill.end_time || '10:00'}"></div></div>
  <label>Who's doing it</label><select id="tf-member"></select>
  <label>Repeats</label><select id="tf-rec"><option value="once" ${prefill.recurring !== 'weekly' ? 'selected' : ''}>This week only</option><option value="weekly" ${prefill.recurring === 'weekly' ? 'selected' : ''}>Weekly</option></select>
  <label>Notes</label><input id="tf-notes" value="${esc(prefill.notes || '')}">
  <div id="tf-clash" class="small"></div>
  <div class="row"><button class="btn" id="tf-save">Save task</button>${prefill.id ? '<button class="btn danger" id="tf-delete">Delete</button>' : ''}<button class="btn secondary" id="tf-cancel">Cancel</button></div>
  <p class="small">Work and Personal tasks never count toward the Weekly workload balance. Clash warnings check the picked date.</p></div>`;
}
async function bindTaskForm(prefill = {}) {
  const members = await api('/members');
  $('#tf-member').innerHTML = '<option value="">Unassigned</option>' + members.map(m => `<option value="${m.id}" ${prefill.member_id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  $('#tf-date').onchange = () => { const d = new Date($('#tf-date').value + 'T12:00:00'); $('#tf-day').value = dayNames[d.getDay()]; };
  $('#tf-day').onchange = () => { const cur = new Date($('#tf-date').value + 'T12:00:00'); const target = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].indexOf($('#tf-day').value); const curIdx = (cur.getDay() + 6) % 7; cur.setDate(cur.getDate() + (target - curIdx)); $('#tf-date').value = todayStr(cur); };
  $('#tf-save').onclick = async () => {
    const body = { title: $('#tf-title').value.trim(), category: $('#tf-cat').value, date: $('#tf-date').value, start_time: $('#tf-start').value, end_time: $('#tf-end').value, member_id: $('#tf-member').value ? Number($('#tf-member').value) : null, recurring: $('#tf-rec').value, notes: $('#tf-notes').value };
    try {
      const saved = prefill.id ? await api('/tasks/' + prefill.id, { method: 'PUT', body: JSON.stringify(body) }) : await api('/tasks', { method: 'POST', body: JSON.stringify(body) });
      const clashes = await api(`/tasks/${saved.id}/clashes`, { method: 'POST' });
      state.day = saved.date; state.weekDate = mondayOf(saved.date); state.monthDate = saved.date; state.view = 'week'; render();
      if (clashes.length) alert('Clash: this overlaps ' + clashes.map(c => c.title + ' ' + c.start_time + '–' + c.end_time).join(', '));
    } catch (e) { $('#task-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };
  const del = $('#tf-delete'); if (del) del.onclick = async () => { if (confirm('Delete this task?')) { await api('/tasks/' + prefill.id, { method: 'DELETE' }); state.view = 'week'; render(); } };
  $('#tf-cancel').onclick = () => { state.view = 'week'; render(); };
}
function bindWeek() {
  const q = s => document.querySelector(s);
  if (q('#view-week')) q('#view-week').onclick = () => { state.viewMode = 'week'; render(); };
  if (q('#view-month')) q('#view-month').onclick = () => { state.viewMode = 'month'; render(); };
  if (q('#week-prev')) q('#week-prev').onclick = () => { state.weekDate = addDaysStr(mondayOf(state.weekDate), -7); state.day = mondayOf(state.weekDate); render(); };
  if (q('#week-next')) q('#week-next').onclick = () => { state.weekDate = addDaysStr(mondayOf(state.weekDate), 7); state.day = mondayOf(state.weekDate); render(); };
  if (q('#month-prev')) q('#month-prev').onclick = () => { const d = new Date(state.monthDate + 'T12:00:00'); d.setMonth(d.getMonth() - 1); state.monthDate = todayStr(d); render(); };
  if (q('#month-next')) q('#month-next').onclick = () => { const d = new Date(state.monthDate + 'T12:00:00'); d.setMonth(d.getMonth() + 1); state.monthDate = todayStr(d); render(); };
  if (q('#month-today')) q('#month-today').onclick = () => { state.monthDate = todayStr(); render(); };
  document.querySelectorAll('.tabs button[data-day]').forEach(b => b.onclick = () => { state.day = b.dataset.day; render(); });
  document.querySelectorAll('.monthcell[data-day]').forEach(c => c.onclick = () => { state.day = c.dataset.day; state.weekDate = mondayOf(c.dataset.day); state.viewMode = 'week'; state.view = 'week'; render(); });
  if (q('#add-task-btn')) q('#add-task-btn').onclick = async () => { $('#task-form').innerHTML = taskFormHtml({ date: state.day }); await bindTaskForm({}); };
  document.querySelectorAll('[data-edit-task]').forEach(b => b.onclick = async (e) => { e.stopPropagation(); const id = b.dataset.editTask; if (!id) return; const t = (await api('/tasks')).find(x => x.id === Number(id)); $('#task-form').innerHTML = taskFormHtml(t); await bindTaskForm(t); window.scrollTo(0, document.body.scrollHeight); });
  document.querySelectorAll('[data-edit-event]').forEach(b => b.onclick = async (e) => { e.stopPropagation(); const id = b.dataset.editEvent; if (!id) return; state.view = 'events'; state.editEventId = Number(id); render(); });
  document.querySelectorAll('[data-todo]').forEach(c => c.onchange = async () => { await api('/todos/' + c.dataset.todo, { method: 'PUT', body: JSON.stringify({ done: c.checked ? 1 : 0 }) }); render(); });
}
/* ---------- other pages (compact CRUD) ---------- */
function simpleForm(title, fields, onSave, extra = '') {
  return `<div class="card"><h2>${title}</h2><div id="form-err"></div>${fields.map(f => f.html).join('')}<div class="row"><button class="btn" id="form-save">Save</button><button class="btn secondary" id="form-cancel">Cancel</button></div>${extra}</div>`;
}
const F = {
  text: (id, label, v = '') => ({ html: `<label>${label}</label><input id="${id}" value="${esc(v)}">` }),
  date: (id, label, v = '') => ({ html: `<label>${label}</label><input id="${id}" type="date" value="${esc(v)}">` }),
  time: (id, label, v = '') => ({ html: `<label>${label}</label><input id="${id}" type="time" value="${esc(v)}">` }),
  num: (id, label, v = 0) => ({ html: `<label>${label}</label><input id="${id}" type="number" value="${v}">` }),
  select: (id, label, opts, v = '') => ({ html: `<label>${label}</label><select id="${id}">${opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select>` }),
};
async function mealsHtml() {
  const meals = await api('/meals'); const grocery = await api('/grocery'); const settings = await api('/settings');
  const budget = Number(settings.weekly_budget_cents || 18000);
  const total = grocery.filter(g => !g.checked).reduce((s, g) => s + g.price_cents * g.qty, 0);
  const pct = budget ? Math.min(100, Math.round(total / budget * 100)) : 0;
  const todayMeals = meals.filter(m => m.date === todayStr());
  return `<div class="card"><h1>Meals</h1><p class="muted">Today: ${todayMeals.map(m => esc(m.meal_type) + ' — ' + esc(m.title) + ' (' + (m.prep_minutes + m.cook_minutes) + ' min)').join(' · ') || 'No meal planned today'}</p>
  <div class="row"><button class="btn" id="add-meal">+ Plan a meal</button><button class="btn secondary" id="add-grocery">+ Grocery item</button></div>
  <h3>This week's meals</h3>${meals.slice(-14).map(m => `<div class="item"><span>${fmtDate(m.date)} · ${esc(m.meal_type)}</span><b>${esc(m.title)}</b><span class="muted">${m.prep_minutes + m.cook_minutes} min total</span><span class="spacer"></span><button class="btn danger" data-del-meal="${m.id}">Delete</button></div>`).join('') || '<p class="muted">No meals planned yet.</p>'}
  <h3>Grocery list — ${money(total)} of ${money(budget)} budget</h3><div class="balance"><div style="width:${pct}%;background:#22c55e"></div></div>
  ${grocery.map(g => `<div class="item"><input type="checkbox" data-grocery="${g.id}" ${g.checked ? 'checked' : ''} style="width:auto"><span>${esc(g.name)}${g.aisle ? ' · ' + esc(g.aisle) : ''}</span><span class="spacer"></span><span>${money(g.price_cents)} × ${g.qty}</span></div>`).join('') || '<p class="muted">Grocery list is empty — add items from planned meals or manually.</p>'}
  <p class="small">Weekly grocery budget is set in Settings. Recipes are quick only — prep + cook 15 minutes or less combined.</p></div><div id="meal-form"></div>`;
}
async function tripsHtml() {
  const trips = await api('/trips');
  return `<div class="card"><h1>Trips</h1><button class="btn" id="add-trip">+ Add trip</button>${trips.map(t => `<div class="item"><span>✈️ <b>${esc(t.name)}</b> — ${esc(t.destination)} · ${t.start_date} to ${t.end_date} <a href="https://www.google.com/maps/search/${encodeURIComponent(t.destination)}" target="_blank" rel="noopener">Map</a></span><span class="spacer"></span><button class="btn danger" data-del-trip="${t.id}">Delete</button></div>`).join('') || '<p class="muted">No trips yet.</p>'}</div><div id="trip-form"></div>`;
}
async function todosHtml() {
  const todos = await api('/todos'); const members = await api('/members');
  return `<div class="card"><h1>To-do</h1><div class="row"><input id="todo-title" placeholder="Add a to-do…" style="flex:1"><input id="todo-due" type="date" style="max-width:170px"><button class="btn" id="todo-add">Add</button></div>
  ${todos.map(t => `<div class="item"><input type="checkbox" data-todo="${t.id}" ${t.done ? 'checked' : ''} style="width:auto"><span style="${t.done ? 'text-decoration:line-through' : ''}">${esc(t.title)}</span><span class="muted">${t.due_date || ''} ${members.find(m => m.id === t.owner_member_id)?.name || ''}</span><span class="spacer"></span><button class="btn danger" data-del-todo="${t.id}">Delete</button></div>`).join('') || '<p class="muted">Nothing to do.</p>'}</div>`;
}
async function healthHtml() {
  const recs = await api('/health'); const members = await api('/members');
  return `<div class="card"><h1>Health</h1><p class="muted">Every record says who it's for.</p><button class="btn" id="add-health">+ Add record</button>
  ${recs.map(r => `<div class="item"><b>${esc(members.find(m => m.id === r.member_id)?.name || '—')}</b><span>${esc(r.title)} · ${esc(r.record_type)} · ${r.record_date}</span><span class="muted">${esc(r.notes || '')}</span><span class="spacer"></span><button class="btn danger" data-del-health="${r.id}">Delete</button></div>`).join('') || '<p class="muted">No health records yet.</p>'}</div><div id="health-form"></div>`;
}
async function eventsHtml() {
  const events = await api('/events'); const members = await api('/members');
  const editId = state.editEventId; state.editEventId = null;
  const edit = editId ? events.find(e => e.id === editId) : null;
  if (edit) window.__editingEventId = edit.id;
  return `<div class="card"><h1>Events</h1><p class="muted">Events never count toward the Weekly workload balance.</p><button class="btn" id="add-event">+ Add event</button>
  <label style="margin-top:10px">Import a calendar file (.ics)</label><div class="row"><input id="ics-file" type="file" accept=".ics"><button class="btn secondary" id="ics-import">Import</button></div>
  ${events.map(e => `<div class="item"><span class="chip cat-Events">${esc(e.event_type)}</span><span><b>${esc(e.title)}</b> · ${fmtDate(e.date)} ${e.start_time}–${e.end_time}${e.location ? ` · <a href="https://www.google.com/maps/search/${encodeURIComponent(e.location)}" target="_blank" rel="noopener">${esc(e.location)}</a>` : ''}</span><span class="spacer"></span><button class="btn danger" data-del-event="${e.id}">Delete</button></div>`).join('') || '<p class="muted">No events yet.</p>'}</div><div id="event-form">${edit ? eventFormHtml(edit, members) : ''}</div>`;
}
function eventFormHtml(prefill = {}, members = []) {
  return `<div class="card"><h2>${prefill.id ? 'Edit event' : 'Add event'}</h2><div id="form-err"></div>
  <label>Title</label><input id="ef-title" value="${esc(prefill.title || '')}">
  <label>Event type</label><select id="ef-type">${['Birthday', 'School', 'Sport', 'Appointment', 'Social', 'Other'].map(t => `<option ${prefill.event_type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
  <div class="grid2"><div><label>Date</label><input id="ef-date" type="date" value="${prefill.date || todayStr()}"></div><div><label>Location</label><input id="ef-loc" value="${esc(prefill.location || '')}" placeholder="Add a Google Maps linkable address"></div></div>
  <div class="grid2"><div><label>Start</label><input id="ef-start" type="time" value="${prefill.start_time || '09:00'}"></div><div><label>End</label><input id="ef-end" type="time" value="${prefill.end_time || '10:00'}"></div></div>
  <label>Notes</label><input id="ef-notes" value="${esc(prefill.notes || '')}">
  <div class="row"><button class="btn" id="ef-save">Save event</button>${prefill.id ? `<button class="btn danger" id="ef-delete">Delete</button>` : ''}<button class="btn secondary" id="ef-cancel">Cancel</button></div></div>`;
}
async function familyHtml() {
  const members = await api('/members');
  return `<div class="card"><h1>Family</h1><p class="muted">Add family members, set who is Primary carer and who is Secondary carer. Only one of each — choosing a role moves it. Children cannot hold a carer role.</p><button class="btn" id="add-member">+ Add family member</button>
  ${members.map(m => `<div class="item"><span class="disc" style="background:${m.colour}">${initials(m.name)}</span><span><b>${esc(m.name)}</b> ${m.relationship ? '· ' + esc(m.relationship) : ''} ${m.type === 'child' ? '· Child' : ''} ${m.carer_role ? '· ' + (m.carer_role === 'primary' ? 'Primary carer' : 'Secondary carer') : ''}<br><span class="small">${m.dob ? 'Born ' + m.dob : ''} ${m.about ? '· ' + esc(m.about) : ''}</span></span><span class="spacer"></span><button class="btn secondary" data-edit-member="${m.id}">Edit</button></div>`).join('') || '<p class="muted">No family members yet — add the first one to start.</p>'}</div><div id="member-form"></div>`;
}
function memberFormHtml(prefill = {}) {
  return `<div class="card"><h2>${prefill.id ? 'Edit family member' : 'Add family member'}</h2><div id="form-err"></div>
  <label>Name</label><input id="mf-name" value="${esc(prefill.name || '')}">
  <label>Relationship (free text)</label><input id="mf-rel" value="${esc(prefill.relationship || '')}" placeholder="e.g. Mum, Dad, Grandma">
  <div class="grid2"><div><label>Date of birth</label><input id="mf-dob" type="date" value="${esc(prefill.dob || '')}"></div><div><label>Member type</label><select id="mf-type"><option value="adult" ${prefill.type !== 'child' ? 'selected' : ''}>Adult</option><option value="child" ${prefill.type === 'child' ? 'selected' : ''}>Child</option></select></div></div>
  <label>Carer role</label><select id="mf-role"><option value="" ${!prefill.carer_role ? 'selected' : ''}>No carer role</option><option value="primary" ${prefill.carer_role === 'primary' ? 'selected' : ''}>Primary carer</option><option value="secondary" ${prefill.carer_role === 'secondary' ? 'selected' : ''}>Secondary carer</option></select>
  <label>About them (likes, sizes, needs — helps outfit and meal suggestions)</label><input id="mf-about" value="${esc(prefill.about || '')}">
  <div class="row"><button class="btn" id="mf-save">Save</button>${prefill.id ? '<button class="btn danger" id="mf-delete">Delete</button>' : ''}<button class="btn secondary" id="mf-cancel">Cancel</button></div></div>`;
}
async function birthdaysHtml() {
  const b = await api('/birthdays');
  return `<div class="card"><h1>Birthdays</h1><p class="muted">Manual entry in Stage 1. Google Contacts birthday sync is a Stage 2 integration.</p><button class="btn" id="add-birthday">+ Add birthday</button>
  ${b.map(x => `<div class="item"><span><b>${esc(x.name)}</b> · ${x.month_day}</span><span class="spacer"></span><button class="btn danger" data-del-birthday="${x.id}">Delete</button></div>`).join('') || '<p class="muted">No birthdays added yet.</p>'}</div><div id="birthday-form"></div>`;
}
async function wearHtml() {
  const w = await getWeather(); const members = await api('/members');
  const dateStr = state.wearDate || todayStr(); const ws = mondayOf(dateStr);
  const tasks = await api(`/tasks/range?from=${dateStr}&to=${dateStr}`); const events = await api('/events'); const trips = await api('/trips');
  const i = w?.daily?.time?.findIndex(t => t === dateStr) ?? -1;
  const hi = i >= 0 ? Math.round(w.daily.temperature_2m_max[i]) : null, uv = i >= 0 ? w.daily.uv_index_max[i] : null, rain = i >= 0 ? (w.daily.precipitation_probability_max[i] ?? 0) : null;
  const suggest = (m) => {
    const out = [];
    if (hi === null) out.push('Weather unavailable — dress for the day as usual.');
    else if (hi >= 28) out.push('Hot day — light, breathable layers, shorts/t-shirt, hat and sunscreen.');
    else if (hi >= 22) out.push('Warm — light top, comfortable bottoms, sunscreen if outside.');
    else if (hi >= 16) out.push('Mild — a light jumper or jacket over a tee.');
    else out.push('Cool — warm layers and a jacket.');
    if (uv !== null && uv >= 5) out.push('High UV — hat, sunglasses and sunscreen.');
    if (rain !== null && rain >= 40) out.push('Rain likely — waterproof jacket and closed shoes.');
    const mine = [...tasks.filter(t => t.member_id === m.id), ...events.filter(e => (JSON.parse(e.who || '[]')).includes(m.id))];
    if (mine.some(t => /sport|swim|gym|run/i.test(t.title))) out.push('Active day — sports clothes and trainers.');
    if (trips.some(t => dateStr >= t.start_date && dateStr <= t.end_date)) out.push('Trip day — pack for the destination and travel comfort.');
    if (m.type === 'child') out.push('Child — easy layers you can add or remove, and a spare outfit if messy play is likely.');
    if (m.about) out.push('Note from profile: ' + m.about);
    return out;
  };
  return `<div class="card"><h1>What to wear — ${fmtDate(dateStr)}</h1><p class="muted">${hi !== null ? `High ${hi}°C · UV ${uv} · ${rain}% rain` : 'Weather unavailable'}</p>
  ${members.map(m => `<div class="item"><span class="disc" style="background:${m.colour}">${initials(m.name)}</span><span><b>${esc(m.name)}</b><br><span class="small">${suggest(m).join(' ')}</span></span></div>`).join('') || '<p class="muted">Add family members first — outfit ideas are tailored per person.</p>'}
  <div class="tabs">${Array.from({ length: 7 }, (_, k) => addDaysStr(ws, k)).map(d => `<button data-wear-day="${d}" class="${d === dateStr ? 'active' : ''}">${fmtDate(d)}</button>`).join('')}</div></div>`;
}
async function settingsHtml() {
  const s = await api('/settings'); const users = await api('/auth/users');
  return `<div class="card"><h1>Settings</h1>
  <label>Weekly grocery budget (AUD)</label><input id="set-budget" type="number" step="0.01" value="${(Number(s.weekly_budget_cents || 18000) / 100).toFixed(2)}">
  <label>Home location (weather)</label><input id="set-loc" value="${esc(s.location || 'Wollert, VIC')}">
  <button class="btn" id="set-save">Save settings</button><div id="set-msg"></div>
  <h3>Family logins</h3><p class="muted">Everyone who signs in with these accounts sees this family's data only.</p>
  ${users.map(u => `<div class="item"><span>${esc(u.name)} · ${esc(u.email)}</span></div>`).join('')}
  <div class="grid2"><div><label>Name</label><input id="inv-name"></div><div><label>Email</label><input id="inv-email" type="email"></div></div><label>Password (8+ characters)</label><input id="inv-pass" type="password">
  <button class="btn secondary" id="inv-add">Add another family login</button><div id="inv-msg"></div>
  <h3>How the week works</h3><p class="small">Bright colours are people; muted colours are task types. Work and Personal tasks never count toward the Weekly workload balance, which is only between the Primary and Secondary carers. Events never count either. Google Calendar sync is Stage 2 — for now, import a calendar file (.ics) from Events.</p>
  <p class="small">Family Plus ($59/year or $6.99/month) is a future preview only — no payments are wired in Stage 1.</p></div>`;
}
// wire up the many small forms after render
const _origBind = bindCommon;
bindCommon = function () {
  _origBind();
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  if (state.view === 'week') bindWeek();
  document.querySelectorAll('[data-del-meal]').forEach(b => b.onclick = async () => { await api('/meals/' + b.dataset.delMeal, { method: 'DELETE' }); render(); });
  document.querySelectorAll('[data-del-trip]').forEach(b => b.onclick = async () => { await api('/trips/' + b.dataset.delTrip, { method: 'DELETE' }); render(); });
  document.querySelectorAll('[data-del-todo]').forEach(b => b.onclick = async () => { await api('/todos/' + b.dataset.delTodo, { method: 'DELETE' }); render(); });
  document.querySelectorAll('[data-del-health]').forEach(b => b.onclick = async () => { await api('/health/' + b.dataset.delHealth, { method: 'DELETE' }); render(); });
  document.querySelectorAll('[data-del-event]').forEach(b => b.onclick = async () => { await api('/events/' + b.dataset.delEvent, { method: 'DELETE' }); render(); });
  document.querySelectorAll('[data-del-birthday]').forEach(b => b.onclick = async () => { await api('/birthdays/' + b.dataset.delBirthday, { method: 'DELETE' }); render(); });
  document.querySelectorAll('[data-grocery]').forEach(c => c.onchange = async () => { await api('/grocery/' + c.dataset.grocery, { method: 'PUT', body: JSON.stringify({ checked: c.checked ? 1 : 0 }) }); render(); });
  document.querySelectorAll('[data-wear-day]').forEach(b => b.onclick = () => { state.wearDate = b.dataset.wearDay; render(); });
  on('add-meal', async () => {
    $('#meal-form').innerHTML = simpleForm('Plan a meal', [F.date('m-date', 'Date', todayStr()), F.select('m-type', 'Meal', ['lunch', 'dinner']), F.text('m-title', 'Dish'), F.num('m-prep', 'Prep minutes', 5), F.num('m-cook', 'Cook minutes', 10)]);
    $('#form-cancel').onclick = render;
    $('#form-save').onclick = async () => { try { await api('/meals', { method: 'POST', body: JSON.stringify({ date: $('#m-date').value, meal_type: $('#m-type').value, title: $('#m-title').value, prep_minutes: Number($('#m-prep').value), cook_minutes: Number($('#m-cook').value) }) }); render(); } catch (e) { $('#form-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; } };
  });
  on('add-grocery', async () => {
    $('#meal-form').innerHTML = simpleForm('Add grocery item', [F.text('g-name', 'Item'), F.text('g-aisle', 'Aisle'), F.num('g-price', 'Price (cents)', 0), F.num('g-qty', 'Quantity', 1)]);
    $('#form-cancel').onclick = render;
    $('#form-save').onclick = async () => { await api('/grocery', { method: 'POST', body: JSON.stringify({ name: $('#g-name').value, aisle: $('#g-aisle').value, price_cents: Number($('#g-price').value), qty: Number($('#g-qty').value) }) }); render(); };
  });
  on('add-trip', async () => {
    $('#trip-form').innerHTML = simpleForm('Add trip', [F.text('t-name', 'Trip name'), F.text('t-dest', 'Destination'), F.date('t-from', 'Start date', todayStr()), F.date('t-to', 'End date', addDaysStr(todayStr(), 2))]);
    $('#form-cancel').onclick = render;
    $('#form-save').onclick = async () => { await api('/trips', { method: 'POST', body: JSON.stringify({ name: $('#t-name').value, destination: $('#t-dest').value, start_date: $('#t-from').value, end_date: $('#t-to').value }) }); render(); };
  });
  on('todo-add', async () => { const t = $('#todo-title').value.trim(); if (!t) return; await api('/todos', { method: 'POST', body: JSON.stringify({ title: t, due_date: $('#todo-due').value }) }); render(); });
  on('add-health', async () => {
    const members = await api('/members');
    $('#health-form').innerHTML = `<div class="card"><h2>Add health record</h2><label>Who it's for</label><select id="h-member">${members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select><label>Title</label><input id="h-title"><label>Type</label><select id="h-type"><option>Note</option><option>Appointment</option><option>Vaccination</option><option>Medication</option></select><label>Date</label><input id="h-date" type="date" value="${todayStr()}"><label>Notes</label><input id="h-notes"><div class="row"><button class="btn" id="h-save">Save</button><button class="btn secondary" id="h-cancel">Cancel</button></div></div>`;
    $('#h-cancel').onclick = render;
    $('#h-save').onclick = async () => { await api('/health', { method: 'POST', body: JSON.stringify({ member_id: Number($('#h-member').value), title: $('#h-title').value, record_type: $('#h-type').value, record_date: $('#h-date').value, notes: $('#h-notes').value }) }); render(); };
  });
  on('add-event', async () => {
    const members = await api('/members'); $('#event-form').innerHTML = eventFormHtml({}, members);
    $('#ef-cancel').onclick = render;
    $('#ef-save').onclick = async () => { try { await api('/events', { method: 'POST', body: JSON.stringify({ title: $('#ef-title').value, event_type: $('#ef-type').value, date: $('#ef-date').value, start_time: $('#ef-start').value, end_time: $('#ef-end').value, location: $('#ef-loc').value, notes: $('#ef-notes').value }) }); render(); } catch (e) { $('#form-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; } };
  });
  on('ics-import', async () => {
    const f = $('#ics-file').files[0]; if (!f) return alert('Choose an .ics file first.');
    const text = await f.text(); const d = await api('/import/ics', { method: 'POST', body: JSON.stringify({ ics: text }) }); alert('Imported ' + d.imported + ' event(s).'); render();
  });
  on('add-member', () => { $('#member-form').innerHTML = memberFormHtml({}); wireMember({}); });
  document.querySelectorAll('[data-edit-member]').forEach(b => b.onclick = async () => { const m = (await api('/members')).find(x => x.id === Number(b.dataset.editMember)); $('#member-form').innerHTML = memberFormHtml(m); wireMember(m); });
  on('add-birthday', () => {
    $('#birthday-form').innerHTML = simpleForm('Add birthday', [F.text('b-name', 'Name'), { html: '<label>Birthday (MM-DD)</label><input id="b-md" placeholder="02-15">' }]);
    $('#form-cancel').onclick = render;
    $('#form-save').onclick = async () => { try { await api('/birthdays', { method: 'POST', body: JSON.stringify({ name: $('#b-name').value, month_day: $('#b-md').value }) }); render(); } catch (e) { $('#form-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; } };
  });
  on('set-save', async () => { await api('/settings', { method: 'PUT', body: JSON.stringify({ weekly_budget_cents: String(Math.round(Number($('#set-budget').value) * 100)), location: $('#set-loc').value }) }); $('#set-msg').innerHTML = '<div class="ok">Settings saved.</div>'; });
  on('inv-add', async () => { try { await api('/auth/invite', { method: 'POST', body: JSON.stringify({ name: $('#inv-name').value, email: $('#inv-email').value, password: $('#inv-pass').value }) }); render(); } catch (e) { $('#inv-msg').innerHTML = `<div class="error">${esc(e.message)}</div>`; } });
  // event edit form (rendered inside eventsHtml)
  const efSave = document.getElementById('ef-save');
  if (efSave && state.view === 'events' && document.querySelector('#event-form .card')) {
    const prefill = (async () => { })();
    // only wire when the form was rendered for editing (it has a delete button or was opened via Add)
    efSave.onclick = async () => {
      const id = window.__editingEventId;
      const body = { title: $('#ef-title').value, event_type: $('#ef-type').value, date: $('#ef-date').value, start_time: $('#ef-start').value, end_time: $('#ef-end').value, location: $('#ef-loc').value, notes: $('#ef-notes').value };
      try { if (id) await api('/events/' + id, { method: 'PUT', body: JSON.stringify(body) }); else await api('/events', { method: 'POST', body: JSON.stringify(body) }); window.__editingEventId = null; render(); } catch (e) { $('#form-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
    };
    const efCancel = document.getElementById('ef-cancel'); if (efCancel) efCancel.onclick = () => { window.__editingEventId = null; render(); };
    const efDel = document.getElementById('ef-delete'); if (efDel) efDel.onclick = async () => { await api('/events/' + window.__editingEventId, { method: 'DELETE' }); window.__editingEventId = null; render(); };
  }
};
function wireMember(prefill) {
  $('#mf-cancel').onclick = render;
  $('#mf-save').onclick = async () => {
    const body = { name: $('#mf-name').value.trim(), relationship: $('#mf-rel').value, dob: $('#mf-dob').value, type: $('#mf-type').value, carer_role: $('#mf-role').value, about: $('#mf-about').value };
    try { if (prefill.id) await api('/members/' + prefill.id, { method: 'PUT', body: JSON.stringify(body) }); else await api('/members', { method: 'POST', body: JSON.stringify(body) }); render(); } catch (e) { $('#form-err').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };
  const del = $('#mf-delete'); if (del) del.onclick = async () => { if (confirm('Delete this family member? Their tasks stay but become unassigned.')) { await api('/members/' + prefill.id, { method: 'DELETE' }); render(); } };
}
// capture editing event id when eventsHtml renders an edit form
const _origEventsHtml = eventsHtml;
// boot
(async () => { if (token) { try { me = await api('/auth/me'); } catch { token = ''; localStorage.removeItem('fo_token'); } } render(); })();
