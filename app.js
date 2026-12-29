'use strict';

/* ---------- Small helpers ---------- */

const $ = sel => document.querySelector(sel);

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node[k] = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.filter(k => k != null));
  return node;
}

function icon(path) {
  const box = document.createElement('template');
  box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  return box.content.firstChild;
}
const ICON = {
  tick: '<path d="m5.5 12.5 4.5 4.5 8.5-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="5.5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="18.5" cy="12" r="2"/>',
};

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const trim = (n, places) => String(Number(n.toFixed(places)));

// Features in other files plug in here, so each one stays in its own file.
const hooks = { start: [], emptyDay: [], dayEnd: [], card: [], settle: [], exercise: [], restored: [] };
const fire = (name, ...args) => hooks[name].flatMap(fn => fn(...args) ?? []);
let rev = 0;      // goes up whenever the log changes, so worked-out numbers know to refresh

/* ---------- Dates: always the phone's own calendar day, as YYYY-MM-DD ---------- */

const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (key, n) => { const d = dateOf(key); d.setDate(d.getDate() + n); return keyOf(d); };
const todayKey = () => keyOf(new Date());
const fmt = (key, opts) => dateOf(key).toLocaleDateString('en-US', opts);

const weekStart = (() => {   // 0 = Sunday
  try {
    const loc = new Intl.Locale(navigator.language);
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info) return info.firstDay % 7;
  } catch { /* older phones */ }
  return /-(US|CA|AU|JP|IL|BR|MX|IN)$/i.test(navigator.language) ? 0 : 1;
})();
const startOfWeek = key => addDays(key, -((dateOf(key).getDay() - weekStart + 7) % 7));

function dayName(key) {
  const today = todayKey();
  if (key === today) return 'Today';
  if (key === addDays(today, -1)) return 'Yesterday';
  if (key === addDays(today, 1)) return 'Tomorrow';
  return fmt(key, { weekday: 'long' });
}
function shortDate(key) {
  const sameYear = key.slice(0, 4) === todayKey().slice(0, 4);
  return fmt(key, { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' });
}

/* ---------- What each kind of exercise tracks ---------- */

const FIELDS = {
  w: { places: 1, max: 6, label: () => state.unit, name: () => 'Weight' },
  r: { places: 0, max: 4, label: () => 'Reps', name: () => 'Reps' },
  s: { places: 0, max: 5, label: () => 'Seconds', name: () => 'Seconds' },
  d: { places: 2, max: 6, label: () => distUnit(), name: () => 'Distance' },
  m: { places: 1, max: 5, label: () => 'Minutes', name: () => 'Minutes' },
};
// "main" fields decide whether a set counts as done.
const TYPES = {
  wr: { fields: ['w', 'r'], main: ['r'], sets: 3 },
  bw: { fields: ['w', 'r'], main: ['r'], sets: 3 },
  time: { fields: ['s'], main: ['s'], sets: 3 },
  wt: { fields: ['w', 's'], main: ['s'], sets: 3 },
  cardio: { fields: ['d', 'm'], main: ['d', 'm'], sets: 1 },
};

/* ---------- State ---------- */

const state = {
  view: todayKey(),
  today: todayKey(),
  lastTouch: Date.now(),
  days: new Map(),      // '2026-12-28' -> { date, updated, entries: [{ id, ex, name, type, sets, note }] }
  custom: [],           // exercises he added himself
  routines: [],         // [{ id, name, items: [exercise ids] }]
  seen: null,           // which celebrations he has already had
  unit: 'lb',
  lastBackup: null,
};
const distUnit = () => (state.unit === 'lb' ? 'mi' : 'km');

const builtIn = new Map(EXERCISES.map(e => [e.id, e]));
const findExercise = id => builtIn.get(id) || state.custom.find(e => e.id === id);
const exerciseOf = entry => findExercise(entry.ex) || { id: entry.ex, name: entry.name, type: entry.type, muscle: '', gear: '' };

const entriesOf = key => state.days.get(key)?.entries || [];
const doneSets = entry => entry.sets.filter(s => s.done);
const isLogged = key => entriesOf(key).some(e => e.sets.some(s => s.done));

/* ---------- Which muscle group a day was ---------- */

// Worked out from the sets each time, so it follows any change to the day.
// The group with the most finished sets wins, and a tie goes to the one done first.
// Warm-ups don't count, and cardio only counts when there was nothing else.
function dayGroup(key) {
  const count = sets => {
    const totals = new Map();
    for (const entry of entriesOf(key)) {
      const group = groupOf(exerciseOf(entry));
      const n = sets(entry);
      if (group && n) totals.set(group, (totals.get(group) || 0) + n);
    }
    if (totals.size > 1) totals.delete('Cardio');
    return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  return count(e => doneSets(e).filter(s => !s.warm).length) || count(e => doneSets(e).length) || null;
}
const GROUP_DAY = { Shoulders: 'Shoulder day', Legs: 'Leg day', Forearms: 'Forearm day' };
const GROUP_SHORT = { Shoulders: 'Delts', Forearms: 'Forearm', 'Full body': 'Full' };
const groupDay = group => GROUP_DAY[group] || `${group} day`;
const groupShort = group => (group ? GROUP_SHORT[group] || group : '');

function saveDay(key) {
  rev++;
  const day = state.days.get(key);
  if (day) {
    day.updated = Date.now();
    if (!day.entries.length) state.days.delete(key);
  }
  state.lastTouch = Date.now();
  askToKeepData();
  return Store.save('days', key, () => state.days.get(key));
}
const saveMeta = (key, read) => Store.save('meta', key, () => ({ key, value: read() }));
const saveCustom = () => saveMeta('custom', () => state.custom);
const saveSettings = () => saveMeta('settings', () => ({ unit: state.unit, lastBackup: state.lastBackup }));

// Asks the phone not to clear this data when it runs low on space.
let asked = false;
function askToKeepData() {
  if (asked) return;
  asked = true;
  try { navigator.storage?.persist?.().catch(() => {}); } catch { /* not supported */ }
}

/* ---------- Units: a number keeps the unit it was typed in ---------- */

function convert(field, value, from, to) {
  if (value == null || from === to) return value;
  const factor = field === 'w' ? 0.45359237 : 1.609344;      // lb to kg, mi to km
  const toMetric = to === 'kg' || to === 'km';
  return Number((toMetric ? value * factor : value / factor).toFixed(FIELDS[field].places));
}
const unitFor = field => (field === 'w' ? state.unit : field === 'd' ? distUnit() : null);

function getValue(set, field) {
  const v = set[field];
  if (v == null) return null;
  return unitFor(field) ? convert(field, v, set[field + 'u'], unitFor(field)) : v;
}
function setValue(set, field, value) {
  if (value == null) { delete set[field]; delete set[field + 'u']; return; }
  set[field] = value;
  if (unitFor(field)) set[field + 'u'] = unitFor(field);
}
const show = value => (value == null ? '' : trim(value, 2));

/* ---------- Last time ---------- */

function lastSession(exId, before) {
  const keys = [...state.days.keys()].filter(k => k < before).sort().reverse();
  for (const key of keys) {
    for (const entry of entriesOf(key)) {
      if (entry.ex !== exId) continue;
      const sets = doneSets(entry);
      if (sets.length) return { date: key, sets };
    }
  }
  return null;
}

function setText(set, type) {
  const v = f => show(getValue(set, f));
  const weight = getValue(set, 'w');
  if (type === 'wr') return weight == null ? `${v('r')} reps` : `${v('w')} × ${v('r')}`;
  if (type === 'bw') return weight ? `+${v('w')} × ${v('r')}` : `${v('r')} reps`;
  if (type === 'time') return `${v('s')} sec`;
  if (type === 'wt') return weight == null ? `${v('s')} sec` : `${v('w')} for ${v('s')} sec`;
  return [set.d != null && `${v('d')} ${distUnit()}`, set.m != null && `${v('m')} min`].filter(Boolean).join(' in ');
}

// The grey numbers in an empty set: the same set last time, or the set above.
function suggestion(entry, set, last) {
  const alike = s => !!s.warm === !!set.warm;
  const mine = entry.sets.filter(alike);
  const spot = mine.indexOf(set);
  const before = last ? last.sets.filter(alike) : [];
  if (before[spot]) return before[spot];
  for (let i = spot - 1; i >= 0; i--) if (mine[i].done) return mine[i];
  return before.at(-1) || null;
}

/* ---------- Changing the log ---------- */

function addExercise(exId, key = state.view) {
  const ex = findExercise(exId);
  const last = lastSession(exId, key);
  const sets = last
    ? last.sets.map(s => ({ id: newId(), ...(s.warm && { warm: true }) }))
    : Array.from({ length: TYPES[ex.type].sets }, () => ({ id: newId() }));
  const entry = { id: newId(), ex: exId, name: ex.name, type: ex.type, sets };
  if (!state.days.has(key)) state.days.set(key, { date: key, entries: [] });
  state.days.get(key).entries.push(entry);
  saveDay(key);
  return entry;
}

function removeEntry(entry, key = state.view) {
  const list = entriesOf(key);
  const at = list.indexOf(entry);
  if (at < 0) return;
  list.splice(at, 1);
  saveDay(key);
  drawLog();
  toast(`${exerciseOf(entry).name} removed`, 'Undo', () => {
    if (!state.days.has(key)) state.days.set(key, { date: key, entries: [] });
    entriesOf(key).splice(at, 0, entry);
    saveDay(key);
    drawLog();
  });
}

function moveEntry(entry, by) {
  const list = entriesOf(state.view);
  const at = list.indexOf(entry);
  list.splice(at, 1);
  list.splice(at + by, 0, entry);
  saveDay(state.view);
  drawLog();
}

function addSet(entry) {
  entry.sets.push({ id: newId() });
  changed(entry);
}

function removeSet(entry, set) {
  const key = state.view;
  const at = entry.sets.indexOf(set);
  if (at < 0) return;
  entry.sets.splice(at, 1);
  changed(entry);
  const filled = TYPES[entry.type].fields.some(f => set[f] != null);
  if (!filled) return;
  toast('Set removed', 'Undo', () => {
    entry.sets.splice(at, 0, set);
    saveDay(key);
    drawLog();
  });
}

function typed(entry, set, field, input) {
  const spec = FIELDS[field];
  let text = input.value.replace(/,/g, '.').replace(spec.places ? /[^\d.]/g : /\D/g, '');
  const dot = text.indexOf('.');
  if (dot >= 0) text = text.slice(0, dot + 1) + text.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  if (text !== input.value) input.value = text;
  setValue(set, field, text === '' || text === '.' ? null : Number(text));

  const { main, fields } = TYPES[entry.type];
  if (main.includes(field)) {
    const has = main.some(f => set[f] != null);
    // Typing reps marks the set done and keeps the grey weight beside it.
    if (has && !set.done && fields.includes('w') && set.w == null) {
      const from = suggestion(entry, set, lastSession(entry.ex, state.view));
      if (from) setValue(set, 'w', getValue(from, 'w'));
    }
    set.done = has;
  }
  changed(entry);
}

function toggleSet(entry, set) {
  const { fields, main } = TYPES[entry.type];
  if (set.done) {
    set.done = false;
  } else {
    const from = suggestion(entry, set, lastSession(entry.ex, state.view));
    if (from) for (const f of fields) if (set[f] == null) setValue(set, f, getValue(from, f));
    if (!main.some(f => set[f] != null)) {
      document.getElementById(`${set.id}-${main[0]}`)?.focus();
      changed(entry);
      return;
    }
    set.done = true;
  }
  changed(entry);
  if (set.done) fire('settle', entry);
}

function changed(entry) {
  saveDay(state.view);
  const card = document.getElementById('card-' + entry.id);
  if (card) paintCard(card, entry);
  drawHeader();
}

/* ---------- Header ---------- */

const dayButtons = Array.from({ length: 7 }, () => {
  const b = el('button', { class: 'day' }, el('span'), el('b'), el('small'));
  b.onclick = () => goTo(b.dataset.key);
  $('#days').append(b);
  return b;
});

function drawHeader() {
  const today = todayKey();
  const sets = entriesOf(state.view).reduce((n, e) => n + doneSets(e).length, 0);
  const year = state.view.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric';
  const group = dayGroup(state.view);
  if (group) {
    const near = ['Today', 'Yesterday', 'Tomorrow'].find(n => n === dayName(state.view)) || fmt(state.view, { weekday: 'short' });
    $('#title').textContent = groupDay(group);
    $('#sub').textContent = `${near}, ${shortDate(state.view)} · ${plural(sets, 'set')}`;
  } else {
    $('#title').textContent = dayName(state.view);
    $('#sub').textContent = fmt(state.view, { month: 'long', day: 'numeric', year }) + (sets ? ` · ${plural(sets, 'set')}` : '');
  }
  $('#today-btn').hidden = state.view === today;
  const first = startOfWeek(state.view);
  dayButtons.forEach((b, i) => {
    const key = addDays(first, i);
    const has = isLogged(key);
    const mark = dayGroup(key);
    b.dataset.key = key;
    b.className = 'day' + (key === state.view ? ' on' : '') + (key === today ? ' now' : '');
    b.children[0].textContent = fmt(key, { weekday: 'short' });
    b.children[1].textContent = Number(key.slice(8));
    b.children[2].textContent = groupShort(mark) || (has ? '•' : '');
    b.setAttribute('aria-label', fmt(key, { weekday: 'long', month: 'long', day: 'numeric' }) + (mark ? `, ${groupDay(mark)}` : has ? ', workout logged' : ''));
    if (key === state.view) b.setAttribute('aria-current', 'date'); else b.removeAttribute('aria-current');
  });
}

function goTo(key) {
  if (key === state.view) return;
  document.activeElement?.blur?.();
  state.view = key;
  drawLog();
  window.scrollTo(0, 0);
}

/* ---------- The day's log ---------- */

function drawLog() {
  const box = $('#log');
  const entries = entriesOf(state.view);
  if (!entries.length) {
    const empty = el('div', { class: 'empty' },
      el('h2', { text: 'No exercises yet' }),
      el('p', { text: 'Tap Add exercise and pick from the list.' }));
    box.replaceChildren(...hooks.emptyDay.reduce((nodes, fn) => fn(nodes), [empty]));
  } else {
    box.replaceChildren(...entries.map(makeCard), ...fire('dayEnd'));
  }
  drawHeader();
}

function makeCard(entry) {
  const ex = exerciseOf(entry);
  const type = TYPES[entry.type];
  const card = el('article', { class: 'card' + (type.fields.length === 1 ? ' one' : ''), id: 'card-' + entry.id, 'aria-label': ex.name });
  const note = el('textarea', {
    class: 'note', rows: 1, maxlength: 500, placeholder: 'Note', 'aria-label': `Note for ${ex.name}`,
    oninput: () => { entry.note = note.value; saveDay(state.view); },
    onblur: () => { if (!note.value.trim()) { delete entry.note; saveDay(state.view); paintCard(card, entry); } },
  });
  card.parts = {
    last: el('p', { class: 'last' }),
    labels: el('div', { class: 'labels', 'aria-hidden': 'true' }),
    rows: el('div'),
    note,
    less: el('button', { class: 'less', text: 'Remove set', onclick: () => removeSet(entry, entry.sets.at(-1)) }),
    byId: new Map(),
  };
  const { last, labels, rows, less } = card.parts;
  card.append(
    el('div', { class: 'card-head' },
      el('div', {},
        el('h2', {}, el('button', { class: 'name', text: ex.name, onclick: () => fire('exercise', entry.ex) })),
        el('p', { class: 'meta', text: [ex.muscle, ex.gear].filter((t, i, all) => t && all.indexOf(t) === i).join(', ') })),
      el('button', { class: 'more', 'aria-label': `Options for ${ex.name}`, onclick: () => entryMenu(entry) }, icon(ICON.more))),
    last, labels, rows, note,
    el('div', { class: 'foot' }, less, el('button', { text: 'Add set', onclick: () => addSet(entry) })),
  );
  paintCard(card, entry);
  return card;
}

function makeRow(entry, set) {
  const { fields } = TYPES[entry.type];
  const inputs = fields.map(field => {
    const spec = FIELDS[field];
    const input = el('input', {
      id: `${set.id}-${field}`, type: 'text', inputmode: spec.places ? 'decimal' : 'numeric',
      maxlength: spec.max, autocomplete: 'off', enterkeyhint: 'next',
      oninput: () => typed(entry, set, field, input),
      onfocus: () => setTimeout(() => { try { input.setSelectionRange(0, 9); } catch { /* fine */ } }, 0),
      onblur: () => { input.value = show(getValue(set, field)); fire('settle', entry); },
      onkeydown: e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const all = [...document.querySelectorAll('#log .row input')];
        const next = all[all.indexOf(input) + 1];
        next ? next.focus() : input.blur();
      },
    });
    return input;
  });
  const num = el('button', { class: 'num', onclick: () => setMenu(entry, set) });
  const tick = el('button', { class: 'tick', onclick: () => toggleSet(entry, set) }, el('i', {}, icon(ICON.tick)));
  const row = el('div', { class: 'row' }, num, ...inputs, tick);
  row.parts = { num, inputs, tick, fields };
  return row;
}

// Updates a card in place, so the keyboard and the field being typed in stay put.
function paintCard(card, entry) {
  const { last, labels, rows, note, less, byId } = card.parts;
  const type = TYPES[entry.type];
  const before = lastSession(entry.ex, state.view);

  last.hidden = !before;
  if (before) last.textContent = `Last time, ${shortDate(before.date)}: ${before.sets.filter(s => !s.warm || before.sets.every(x => x.warm)).map(s => setText(s, entry.type)).join(', ')}`;

  const heads = type.fields.map(f => (f === 'w' && entry.type === 'bw' ? `+${state.unit}` : FIELDS[f].label()));
  labels.replaceChildren(...['Set', ...heads, 'Done'].map(text => el('span', { text })));

  const keep = new Set(entry.sets.map(s => s.id));
  for (const [id, row] of byId) if (!keep.has(id)) { row.remove(); byId.delete(id); }

  let working = 0;
  entry.sets.forEach((set, i) => {
    let row = byId.get(set.id);
    if (!row) { row = makeRow(entry, set); byId.set(set.id, row); }
    if (rows.children[i] !== row) rows.insertBefore(row, rows.children[i] || null);

    const label = set.warm ? 'W' : String(++working);
    const name = set.warm ? 'Warm-up set' : `Set ${label}`;
    const { num, inputs, tick, fields } = row.parts;
    row.classList.toggle('done', !!set.done);
    num.textContent = label;
    num.classList.toggle('warm', !!set.warm);
    num.setAttribute('aria-label', `${name}, options`);
    tick.setAttribute('aria-label', `${name} done`);
    tick.setAttribute('aria-pressed', String(!!set.done));

    const hint = set.done ? null : suggestion(entry, set, before);
    inputs.forEach((input, n) => {
      const field = fields[n];
      const text = show(getValue(set, field));
      if (document.activeElement !== input && input.value !== text) input.value = text;
      input.placeholder = (hint && show(getValue(hint, field))) || '–';
      input.setAttribute('aria-label', `${name}, ${FIELDS[field].name()}${unitFor(field) ? ' in ' + unitFor(field) : ''}`);
    });
  });

  less.hidden = entry.sets.length < 2;
  note.hidden = entry.note == null;
  if (document.activeElement !== note) note.value = entry.note || '';
  fire('card', card, entry);
}

/* ---------- Dialogs ---------- */

function openDialog(d) {
  document.activeElement?.blur?.();      // otherwise the keyboard pops back up on close
  if (!d.open) d.showModal();
}
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', e => {      // a tap outside closes it
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
}

function menu(title, items) {
  $('#menu-title').textContent = title;
  $('#menu-items').replaceChildren(...items.filter(Boolean).map(([text, act, bad]) =>
    el('button', { text, class: bad ? 'bad' : null, onclick: () => { $('#menu').close(); act(); } })));
  openDialog($('#menu'));
}

function entryMenu(entry) {
  const list = entriesOf(state.view);
  const at = list.indexOf(entry);
  menu(exerciseOf(entry).name, [
    hooks.exercise.length && ['See progress', () => fire('exercise', entry.ex)],
    entry.note == null && ['Add a note', () => {
      entry.note = '';
      const card = document.getElementById('card-' + entry.id);
      paintCard(card, entry);
      card.parts.note.focus();
    }],
    at > 0 && ['Move up', () => moveEntry(entry, -1)],
    at < list.length - 1 && ['Move down', () => moveEntry(entry, 1)],
    ['Remove exercise', () => removeEntry(entry), true],
    ['Cancel', () => {}],
  ]);
}

function setMenu(entry, set) {
  const at = entry.sets.filter(s => !s.warm).indexOf(set) + 1;
  menu(`${exerciseOf(entry).name}, ${set.warm ? 'warm-up set' : 'set ' + at}`, [
    [set.warm ? 'Change to a normal set' : 'Mark as warm-up', () => {
      if (set.warm) delete set.warm; else set.warm = true;
      changed(entry);
    }],
    entry.sets.length > 1 && ['Remove this set', () => removeSet(entry, set), true],
    ['Cancel', () => {}],
  ]);
}

let toastTimer;
function toast(text, action, act) {
  $('.toast')?.remove();
  clearTimeout(toastTimer);
  const box = el('div', { class: 'toast', role: 'status' }, el('span', { text }));
  if (action) box.append(el('button', { text: action, onclick: () => { box.remove(); act(); } }));
  const open = [...document.querySelectorAll('dialog[open]')].at(-1);
  (open || document.body).append(box);
  toastTimer = setTimeout(() => box.remove(), action ? 6000 : 3000);
}

/* ---------- Exercise list ---------- */

const picker = { group: 'All', firstAdded: null, target: null };   // target: a routine being edited, or null for the day
const groupOf = ex => Object.keys(GROUPS).find(g => GROUPS[g].includes(ex.muscle));
const plain = text => text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const chips = ['All', ...Object.keys(GROUPS)].map(name => {
  const b = el('button', { text: name, onclick: () => { picker.group = name; drawList(); $('#list').scrollTop = 0; } });
  $('#chips').append(b);
  return b;
});

// "Core" was renamed "Abs". Anything unknown goes under Full body so it stays findable.
function tidyMuscle(ex) {
  const muscle = ex.muscle === 'Core' ? 'Abs' : ex.muscle;
  return { ...ex, muscle: groupOf({ muscle }) ? muscle : 'Full body' };
}
const allExercises = () => [...state.custom.filter(e => !e.gone), ...EXERCISES];

function matches(ex, words) {
  const hay = plain(`${ex.name} ${ex.muscle} ${groupOf(ex) || ''} ${ex.gear || ''} ${ex.words || ''}`).split(' ');
  const joined = plain(ex.name).replace(/ /g, '');
  return words.every(w => {
    const single = w.length > 3 ? w.replace(/s$/, '') : w;
    return hay.some(h => h.startsWith(single)) || (single.length > 3 && joined.includes(single));
  });
}
function rank(ex, query) {
  const name = plain(ex.name);
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  return query.split(' ').every(w => name.includes(w.length > 3 ? w.replace(/s$/, '') : w)) ? 2 : 3;
}

function recentExercises() {
  const out = [];
  for (const key of [...state.days.keys()].sort().reverse()) {
    if (key === state.view) continue;
    for (const e of entriesOf(key)) {
      const ex = findExercise(e.ex);
      if (ex && !ex.gone && !out.includes(ex) && doneSets(e).length) out.push(ex);
      if (out.length === 8) return out;
    }
  }
  return out;
}

function openPicker({ group = 'All', target = null } = {}) {
  picker.group = group;
  picker.target = target;
  picker.firstAdded = null;
  $('#search').value = '';
  const name = dayName(state.view);
  $('#picker-sub').textContent = target ? target.label : `For ${/day$/.test(name) && !/^(To|Yes)/.test(name) ? name : name.toLowerCase()}, ${shortDate(state.view)}`;
  openDialog($('#picker'));
  drawList();
  chips.find(b => b.textContent === group).scrollIntoView({ inline: 'center', block: 'nearest' });
  $('#list').scrollTop = 0;
}

function drawList() {
  chips.forEach(b => b.setAttribute('aria-pressed', String(b.textContent === picker.group)));
  const query = plain($('#search').value);
  const list = $('#list');
  const inGroup = allExercises().filter(ex => picker.group === 'All' || groupOf(ex) === picker.group);
  const out = [];
  const section = (title, items) => {
    if (!items.length) return;
    if (title) out.push(el('h3', { text: title }));
    items.forEach((ex, i) => out.push(makeItem(ex, !title && i === 0, i === items.length - 1)));
  };

  if (query) {
    const words = query.split(' ');
    const search = pool => pool.filter(ex => matches(ex, words)).map((ex, i) => [rank(ex, query), i, ex])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
    const found = search(inGroup);
    const wider = found.length || picker.group === 'All' ? [] : search(allExercises());
    section('', found);
    section(`Not in ${picker.group}, but found here`, wider);
    if (!found.length && !wider.length) out.push(el('p', { class: 'none', text: 'No match in the list.' }));
    const raw = $('#search').value.trim();
    out.push(el('button', { class: 'new', text: `Add "${raw}" as a new exercise`, onclick: () => openOwn(null, raw) }));
  } else {
    if (picker.group === 'All') {
      section('Recent', recentExercises());
      for (const g of Object.keys(GROUPS)) section(g, inGroup.filter(ex => groupOf(ex) === g));
    } else {
      section(picker.group, inGroup);
    }
    out.push(el('button', { class: 'new', text: 'Add your own exercise', onclick: () => openOwn(null, '') }));
  }
  list.replaceChildren(...out);
}

function makeItem(ex, first, end) {
  const small = el('small');
  const pick = el('button', { class: 'pick', 'data-ex': ex.id, onclick: () => tapExercise(ex) },
    el('span', { text: ex.name }, small), el('i'));
  const item = el('div', { class: 'item' + (first ? ' first' : '') + (end ? ' end' : '') }, pick);
  if (ex.own) item.append(el('button', { class: 'edit', text: 'Edit', 'aria-label': `Edit ${ex.name}`, onclick: () => openOwn(ex) }));
  paintItem(pick);
  return item;
}

function paintItem(pick) {
  const ex = findExercise(pick.dataset.ex);
  const here = picker.target ? [] : entriesOf(state.view).filter(e => e.ex === ex.id);
  const on = picker.target ? picker.target.has(ex.id) : here.length > 0;
  const sets = here.reduce((n, e) => n + doneSets(e).length, 0);
  pick.setAttribute('aria-pressed', String(on));
  pick.querySelector('small').textContent = on
    ? (sets ? `Added, ${plural(sets, 'set')} done` : 'Added')
    : [ex.muscle, ex.gear].filter((t, i, all) => t && all.indexOf(t) === i).join(', ') || 'Your own';
  pick.querySelector('i').replaceChildren(icon(on ? ICON.tick : ICON.plus));
}
function paintItems(exId) {
  for (const p of document.querySelectorAll('.pick')) if (p.dataset.ex === exId) paintItem(p);
}

function tapExercise(ex) {
  if (picker.target) { picker.target.toggle(ex.id); paintItems(ex.id); return; }
  const here = entriesOf(state.view).find(e => e.ex === ex.id);
  if (!here) {
    const entry = addExercise(ex.id);
    picker.firstAdded ??= entry.id;
  } else {
    const filled = here.note || here.sets.some(s => TYPES[here.type].fields.some(f => s[f] != null));
    if (filled) { toast('Already has sets. Remove it from the day itself.'); return; }
    const list = entriesOf(state.view);
    list.splice(list.indexOf(here), 1);
    if (picker.firstAdded === here.id) picker.firstAdded = null;
    saveDay(state.view);
  }
  paintItems(ex.id);
  drawLog();
}

$('#picker').addEventListener('close', () => {
  const { target } = picker;
  picker.target = null;
  if (target) { target.done(); return; }
  const card = picker.firstAdded && document.getElementById('card-' + picker.firstAdded);
  if (!card) return;
  card.classList.add('fresh');
  card.scrollIntoView({ block: 'nearest' });
  if (card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: 'start' });
});

/* ---------- His own exercises ---------- */

let editing = null;
for (const g of Object.keys(GROUPS)) {
  const group = el('optgroup', { label: g });
  group.append(...GROUPS[g].map(m => el('option', { value: m, text: m })));
  $('#own-muscle').append(group);
}

function openOwn(ex, name = '') {
  editing = ex;
  const guess = GROUPS[picker.group]?.[0] || 'Chest';
  $('#own-title').textContent = ex ? 'Edit exercise' : 'New exercise';
  $('#own-name').value = ex ? ex.name : name.charAt(0).toUpperCase() + name.slice(1);
  $('#own-muscle').value = ex ? ex.muscle : guess;
  $('#own-type').value = ex ? ex.type : guess === 'Cardio' ? 'cardio' : 'wr';
  $('#own-type').disabled = !!ex;       // changing this would scramble old sets
  $('#own-delete').hidden = !ex;
  $('#own-save').textContent = ex ? 'Save' : 'Add';
  $('#own-error').hidden = true;
  openDialog($('#own'));
}

$('#own-form').onsubmit = e => {
  e.preventDefault();
  const name = $('#own-name').value.trim().replace(/\s+/g, ' ');
  const clash = allExercises().find(x => x !== editing && plain(x.name) === plain(name) && plain(name));
  const error = !name ? 'Give the exercise a name.' : clash ? `"${clash.name}" is already in the list.` : '';
  $('#own-error').textContent = error;
  $('#own-error').hidden = !error;
  if (error) { $('#own-name').focus(); return; }
  if (editing) {
    Object.assign(editing, { name, muscle: $('#own-muscle').value });
  } else {
    const ex = { id: 'own-' + newId(), name, muscle: $('#own-muscle').value, gear: '', type: $('#own-type').value, own: true };
    state.custom.unshift(ex);
    if (picker.target) picker.target.toggle(ex.id);
    else { const entry = addExercise(ex.id); picker.firstAdded ??= entry.id; }
    $('#search').value = '';
    toast(`${name} added`);
  }
  saveCustom();
  $('#own').close();
  drawList();
  drawLog();
};
$('#own-cancel').onclick = () => $('#own').close();
$('#own-delete').onclick = () => {
  const ex = editing;
  ex.gone = true;             // hidden from the list, old workouts keep it
  saveCustom();
  $('#own').close();
  drawList();
  toast(`${ex.name} deleted from the list`, 'Undo', () => { delete ex.gone; saveCustom(); drawList(); });
};

/* ---------- Month calendar ---------- */

let month = null;      // first day of the month on show
function drawMonth() {
  $('#month').textContent = fmt(month, { month: 'long', year: 'numeric' });
  const today = todayKey();
  const count = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const lead = (dateOf(month).getDay() - weekStart + 7) % 7;
  const cells = Array.from({ length: lead }, () => el('span'));
  let logged = 0;
  for (let d = 1; d <= count; d++) {
    const key = month.slice(0, 8) + pad(d);
    const has = isLogged(key);
    const mark = dayGroup(key);
    if (has) logged++;
    cells.push(el('button', {
      class: 'cell' + (has ? ' has' : '') + (key === today ? ' now' : '') + (key === state.view ? ' on' : ''),
      'aria-label': fmt(key, { weekday: 'long', month: 'long', day: 'numeric' }) + (mark ? `, ${groupDay(mark)}` : has ? ', workout logged' : ''),
      onclick: () => { $('#calendar').close(); goTo(key); },
    }, el('b', { text: d }), el('small', { text: groupShort(mark) })));
  }
  while (cells.length < 42) cells.push(el('span', { class: 'cell' }));   // same height every month
  $('#grid').replaceChildren(...cells);
  $('#month-count').textContent = logged ? `${plural(logged, 'workout day')} this month` : 'No workouts logged this month';
}
function moveMonth(by) {
  const d = dateOf(month);
  d.setMonth(d.getMonth() + by);
  month = keyOf(d);
  drawMonth();
}
$('#names').append(...Array.from({ length: 7 }, (_, i) => el('span', { text: fmt(addDays('2026-11-01', i + weekStart), { weekday: 'short' }) })));
$('#cal-btn').onclick = () => { month = state.view.slice(0, 8) + '01'; drawMonth(); openDialog($('#calendar')); };
$('#month-prev').onclick = () => moveMonth(-1);
$('#month-next').onclick = () => moveMonth(1);

/* ---------- Settings and backup ---------- */

function drawSettings() {
  for (const b of document.querySelectorAll('[data-unit]')) b.setAttribute('aria-pressed', String(b.dataset.unit === state.unit));
  const days = [...state.days.keys()].filter(isLogged).length;
  $('#backup-info').textContent = `${plural(days, 'workout day')} saved on this phone. ` +
    (state.lastBackup ? `Last backup ${shortDate(keyOf(new Date(state.lastBackup)))}.` : 'No backup yet.');
}
$('#set-btn').onclick = () => { $('#backup-note').textContent = ''; drawSettings(); openDialog($('#settings')); };
$('#settings-done').onclick = () => $('#settings').close();
for (const b of document.querySelectorAll('[data-unit]')) {
  b.onclick = () => { state.unit = b.dataset.unit; saveSettings(); drawSettings(); drawLog(); };
}

function backupText() {
  return JSON.stringify({
    app: 'gym-log', version: 1, saved: new Date().toISOString(), unit: state.unit,
    custom: state.custom, routines: state.routines, seen: state.seen, days: [...state.days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)),
  }, null, 1);
}

// Returns true once the file has been handed over.
async function handOver(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return true;
  }
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

$('#backup-save').onclick = async () => {
  try {
    const ok = await (window.saveFile || handOver)(`HunCody-${todayKey()}.json`, backupText());
    if (!ok) throw new Error('not saved');
    state.lastBackup = Date.now();
    saveSettings();
    drawSettings();
    $('#backup-note').textContent = 'Backup file created. Keep it somewhere off this phone, like iCloud Drive.';
  } catch (err) {
    $('#backup-note').textContent = err?.name === 'AbortError' ? '' : 'The file was not saved. Try again.';
  }
};
$('#backup-load').onclick = () => $('#backup-file').click();
$('#backup-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const n = restore(JSON.parse(await file.text()));
    $('#backup-note').textContent = n ? `Restored ${plural(n, 'day')}.` : 'Everything in that file is already here.';
  } catch (err) {
    console.error(err);
    $('#backup-note').textContent = 'That file is not a HunCody backup.';
  }
  drawSettings();
  drawLog();
};

// Adds what is missing. A day on both sides keeps whichever was changed last.
function restore(data) {
  if (data?.app !== 'gym-log' || !Array.isArray(data.days)) throw new Error('Not a backup file');
  for (const x of Array.isArray(data.custom) ? data.custom : []) {
    if (typeof x?.id !== 'string' || typeof x.name !== 'string' || !TYPES[x.type] || findExercise(x.id)) continue;
    state.custom.push({ id: x.id, name: x.name.slice(0, 60), muscle: tidyMuscle(x).muscle, gear: '', type: x.type, own: true, ...(x.gone && { gone: true }) });
  }
  saveCustom();
  for (const r of Array.isArray(data.routines) ? data.routines : []) {
    if (typeof r?.id !== 'string' || !Array.isArray(r.items) || state.routines.some(x => x.id === r.id)) continue;
    state.routines.push({ id: r.id, name: String(r.name || 'Routine').slice(0, 40), items: r.items.filter(x => typeof x === 'string') });
  }
  saveMeta('routines', () => state.routines);
  let count = 0;
  for (const day of data.days) {
    const clean = cleanDay(day);
    if (!clean) continue;
    const mine = state.days.get(clean.date);
    if (mine && (mine.updated || 0) >= clean.updated) continue;
    state.days.set(clean.date, clean);
    Store.save('days', clean.date, () => state.days.get(clean.date));
    count++;
  }
  rev++;
  fire('restored', data);
  return count;
}

function cleanDay(day) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day?.date) || !Array.isArray(day.entries)) return null;
  const entries = day.entries.filter(e => typeof e?.ex === 'string' && TYPES[e.type] && Array.isArray(e.sets)).map(e => ({
    id: newId(), ex: e.ex, name: String(e.name || 'Exercise').slice(0, 60), type: e.type,
    ...(typeof e.note === 'string' && { note: e.note.slice(0, 500) }),
    sets: e.sets.filter(s => s && typeof s === 'object').map(s => {
      const set = { id: newId() };
      if (s.warm) set.warm = true;
      for (const f of TYPES[e.type].fields) {
        if (!Number.isFinite(s[f]) || s[f] < 0) continue;
        set[f] = s[f];
        if (f === 'w') set.wu = s.wu === 'kg' ? 'kg' : 'lb';
        if (f === 'd') set.du = s.du === 'km' ? 'km' : 'mi';
      }
      set.done = !!s.done && TYPES[e.type].main.some(f => set[f] != null);
      return set;
    }),
  })).filter(e => e.sets.length);
  return entries.length ? { date: day.date, updated: Number(day.updated) || 1, entries } : null;
}

/* ---------- Notices ---------- */

function notice(id, text, action, act) {
  document.getElementById(id)?.remove();
  if (!text) return;
  $('#notices').append(el('div', { class: 'notice', id, role: 'status' }, el('span', { text }),
    action ? el('button', { text: action, onclick: act }) : null));
}

Store.onStatus(ok => notice('save-problem', ok ? '' : 'The last change is not saved yet.', 'Try again', () => Store.retry()));

/* ---------- Everything else ---------- */

$('#add-btn').onclick = () => openPicker();
$('#picker-done').onclick = () => $('#picker').close();
$('#search').oninput = () => { drawList(); $('#list').scrollTop = 0; };
$('#search').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
$('#list').addEventListener('touchmove', () => { if (document.activeElement === $('#search')) $('#search').blur(); }, { passive: true });
$('#today-btn').onclick = () => goTo(todayKey());
$('#week-prev').onclick = () => goTo(addDays(state.view, -7));
$('#week-next').onclick = () => goTo(addDays(state.view, 7));

let touchX = null, touchY = null;
$('#week').addEventListener('touchstart', e => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
$('#week').addEventListener('touchend', e => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX, dy = e.changedTouches[0].clientY - touchY;
  touchX = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) { e.preventDefault(); goTo(addDays(state.view, dx < 0 ? 7 : -7)); }
});

// Room at the end of the exercise list while the keyboard is up.
window.visualViewport?.addEventListener('resize', () => {
  const kb = Math.max(0, window.innerHeight - window.visualViewport.height);
  document.documentElement.style.setProperty('--kb', (kb > 80 ? kb : 0) + 'px');
});

// Coming back on a new day opens that day, unless a workout is running past midnight.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { Store.retry(); return; }
  const now = todayKey();
  if (now === state.today) return;
  const wasToday = state.view === state.today;
  const idle = Date.now() - state.lastTouch > 3 * 3600 * 1000;
  state.today = now;
  if (wasToday && idle && !document.querySelector('dialog[open]')) goTo(now); else drawHeader();
});
window.addEventListener('pagehide', () => Store.retry());

const inPhoneBrowser = /iPhone|iPad|iPod/.test(navigator.userAgent)
  && !(navigator.standalone || matchMedia('(display-mode: standalone)').matches);

function installApp() {
  if (!document.querySelector('link[rel=manifest]')) return;       // the preview copy has none
  if (inPhoneBrowser) {
    notice('install', 'To install: tap Share, then Add to Home Screen. Log workouts from the icon, since anything logged here in the browser stays here.');
  }
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data === 'updated') toast('A new version is ready', 'Reload', () => location.reload());
  });
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
    .then(reg => reg.active.postMessage('check')).catch(err => console.warn('Offline mode is off', err));
}

async function start() {
  const saved = await Store.load();
  if (saved) {
    for (const day of saved.days) state.days.set(day.date, day);
    state.custom = (saved.meta.custom || []).map(tidyMuscle);
    state.routines = saved.meta.routines || [];
    state.seen = saved.meta.seen || null;
    state.unit = saved.meta.settings?.unit === 'kg' ? 'kg' : 'lb';
    state.lastBackup = saved.meta.settings?.lastBackup || null;
  } else {
    notice('no-store', 'Saved workouts could not be opened, so nothing logged now will be kept.', 'Reload', () => location.reload());
  }
  installApp();
  let noteKey = saved?.meta.noteKey;
  if (typeof AccessCode !== 'undefined' && (saved?.meta.access !== AccessCode.id || !noteKey)) {
    noteKey = await AccessCode.ask(inPhoneBrowser);
    saveMeta('access', () => AccessCode.id);
    saveMeta('noteKey', () => noteKey);
    AccessCode.open();
  }
  rev++;
  drawLog();
  document.documentElement.dataset.ready = '1';
  fire('start', noteKey);
}
document.addEventListener('DOMContentLoaded', start);      // once every file has loaded
