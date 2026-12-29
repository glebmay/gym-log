'use strict';
/* What pops up and when: new records, new ranks, sealed notes and the recap. */

const Celebrate = (() => {
  const queue = [];
  let notes = [];
  const seen = () => state.seen;
  const save = () => saveMeta('seen', () => state.seen);

  /* ----- Confetti ----- */

  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = el('canvas', { class: 'confetti', 'aria-hidden': 'true' });
    ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(canvas);
    const w = canvas.width = window.innerWidth, h = canvas.height = window.innerHeight, c = canvas.getContext('2d');
    const colors = ['#1f47c8', '#86a3ff', '#e3a60c', '#c62f2a', '#ffffff', '#2c8a55'];
    const bits = Array.from({ length: 90 }, () => ({ x: w * (0.2 + Math.random() * 0.6), y: h * 0.25, vx: (Math.random() - 0.5) * 520, vy: -Math.random() * 520 - 80, s: 5 + Math.random() * 6, a: Math.random() * 6, va: (Math.random() - 0.5) * 12, color: colors[Math.floor(Math.random() * colors.length)] }));
    let last = performance.now(), age = 0;
    (function frame(t) {
      const dt = Math.min(0.04, Math.max(0, (t - last) / 1000)); last = t; age += dt;
      c.clearRect(0, 0, w, h);
      for (const b of bits) {
        b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
        c.save(); c.translate(b.x, b.y); c.rotate(b.a); c.globalAlpha = Math.max(0, Math.min(1, 2.4 - age)); c.fillStyle = b.color;
        c.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); c.restore();
      }
      if (age < 2.4) requestAnimationFrame(frame); else canvas.remove();
    })(last);
  }

  /* ----- Record banner ----- */

  let timer;
  function banner(title, text) {
    $('.cheer')?.remove();
    clearTimeout(timer);
    const box = el('button', { class: 'cheer', role: 'status', onclick: () => box.remove() },
      icon('<path fill="currentColor" d="m12 3.2 2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.2 6-.9z"/>'),
      el('span', {}, el('b', { text: title }), el('small', { text })));
    document.body.append(box);
    timer = setTimeout(() => box.remove(), 4500);
    confetti();
  }

  function checkRecords(entry) {
    if (state.view !== todayKey() || !entriesOf(state.view).includes(entry)) return false;
    const had = entry.cheered || [];
    const fresh = [...Progress.recordSets(entry, state.view).values()].filter(text => !had.includes(text));
    if (!fresh.length) return false;
    entry.cheered = [...had, ...fresh];
    saveDay(state.view);
    banner(`New record: ${exerciseOf(entry).name}`, fresh.join(' and '));
    return true;
  }

  /* ----- Notes ----- */

  async function unseal(keyHex) {
    if (typeof SEALED_NOTES === 'undefined' || !SEALED_NOTES || !keyHex) return [];
    try {
      const raw = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', Uint8Array.from(keyHex.match(/../g), h => parseInt(h, 16)), 'AES-GCM', false, ['decrypt']);
      const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(SEALED_NOTES.iv) }, key, raw(SEALED_NOTES.data));
      return JSON.parse(new TextDecoder().decode(out));
    } catch (err) { console.warn('Notes stay sealed', err); return []; }
  }

  const pounds = s => (s.wu === 'kg' ? s.w / 0.45359237 : s.w);
  function reached({ when }) {
    const days = Progress.workoutDays(), today = todayKey();
    if (when.workouts) return days.length >= when.workouts;
    if (when.group) return days.filter(d => dayGroup(d) === when.group[0]).length >= when.group[1];
    if (when.lift) return Progress.historyOf(when.lift[0]).some(h => h.sets.some(s => s.w != null && s.r !== 0 && pounds(s) >= when.lift[1] - 0.05));
    if (when.weeks) return Progress.streak() >= when.weeks;
    if (when.records) return days.reduce((n, d) => n + entriesOf(d).reduce((m, e) => m + Progress.recordSets(e, d).size, 0), 0) >= when.records;
    if (when.away) return days.at(-1) === today && days.length > 1 && Routines.daysBetween(days.at(-2), today) >= when.away;
    if (when.date) return today.endsWith(when.date);
    return false;
  }
  // Some notes depend on today, so there is nothing to have missed.
  const momentary = ({ when }) => !!(when.away || when.date);
  const slot = note => (note.when.date?.length === 5 ? `${note.id}-${todayKey().slice(0, 4)}` : note.id);

  // Milestones passed before a note existed, or before a restore, are skipped.
  function skipPassed(list) {
    for (const n of list) if (!momentary(n) && !(n.id in seen().notes) && reached(n)) seen().notes[n.id] = 'skipped';
    for (const n of list) if (!seen().known.includes(n.id)) seen().known.push(n.id);
  }

  /* ----- Ranks and notes, shown one at a time ----- */

  function check() {
    if (!seen()) return;
    const at = Progress.rankAt(Progress.workoutDays().length);
    let changed = false;
    if (at > seen().rank) {
      seen().rank = at;
      changed = true;
      const rank = Progress.RANKS[at];
      queue.push({ art: Progress.plate(rank, 150), kicker: 'New rank', title: rank[1], text: `${plural(rank[0], 'workout')} logged.`, party: true });
    }
    for (const n of notes) {
      const id = slot(n);
      if (id in seen().notes || !reached(n)) continue;
      seen().notes[id] = todayKey();
      changed = true;
      queue.push(noteView(n));
    }
    if (changed) save();
    showNext();
  }
  const noteView = n => ({ art: envelope(), kicker: 'A note for you', title: n.title, text: n.text, party: true });
  function envelope() {
    const box = document.createElement('template');
    box.innerHTML = '<svg viewBox="0 0 120 90" width="132" height="99" aria-hidden="true" class="envelope"><rect x="6" y="14" width="108" height="70" rx="9" class="e1"/><path d="M8 78 48 46M112 78 72 46" class="e2"/><path d="M9 19 60 57l51-38" class="e2"/><path d="M60 69c-9-6.6-14-11.4-14-17a8 8 0 0 1 14-5.2A8 8 0 0 1 74 52c0 5.6-5 10.4-14 17z" class="e3"/></svg>';
    return box.content.firstChild;
  }

  const busy = () => document.querySelector('dialog[open]') || document.activeElement?.matches?.('input, textarea');
  function showNext() {
    if (!queue.length || busy()) return;
    present(queue.shift());
  }
  function present(m) {
    $('#moment-art').replaceChildren(m.art);
    $('#moment-kicker').textContent = m.kicker;
    $('#moment-title').textContent = m.title;
    $('#moment-text').textContent = m.text;
    openDialog($('#moment'));
    if (m.party) confetti();
  }
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', () => setTimeout(showNext, 350));

  // Notes he has already opened, to read again.
  function shelf() {
    const list = notes.map(n => [n, Object.entries(seen()?.notes || {}).filter(([id, v]) => v !== 'skipped' && (id === n.id || id.startsWith(n.id + '-'))).map(([, v]) => v).sort().at(-1)]).filter(([, date]) => date);
    if (!list.length) return [];
    return [el('h3', { text: 'Your notes' }), el('div', {}, ...list.map(([n, date], i) =>
      el('div', { class: 'item' + (i ? '' : ' first') + (i === list.length - 1 ? ' end' : '') },
        el('button', { class: 'pick', onclick: () => present({ ...noteView(n), party: false }) }, el('span', { text: n.title }, el('small', { text: `Opened ${shortDate(date)}` }))))))];
  }

  /* ----- Last month's recap, offered in the first week of a new one ----- */

  function offerRecap() {
    const today = todayKey(), last = Progress.shift(today.slice(0, 7), -1);
    if (Number(today.slice(8)) > 7 || seen().recap === last || !Progress.workoutDays().some(d => d.startsWith(last))) return;
    notice('recap-ready', `Your ${fmt(last + '-01', { month: 'long' })} recap is ready.`, 'See it', () => {
      notice('recap-ready');
      seen().recap = last;
      save();
      Progress.openRecap(last);
    });
  }

  hooks.settle.push(entry => {
    // Waits a moment, so moving from weight to reps doesn't count as finished.
    setTimeout(() => {
      if (document.activeElement?.matches?.('#card-' + entry.id + ' .row input')) return;
      setTimeout(check, checkRecords(entry) ? 3000 : 700);      // lets the record have its moment
    }, 120);
    return [];
  });

  hooks.start.push(async key => {
    const blank = { rank: Progress.rankAt(Progress.workoutDays().length), notes: {}, known: [], recap: null };
    state.seen = { ...blank, ...state.seen };
    notes = await unseal(key);
    skipPassed(notes.filter(n => !seen().known.includes(n.id)));
    save();
    offerRecap();
    check();
  });
  hooks.restored.push(data => {
    const old = data.seen && typeof data.seen === 'object' ? data.seen : {};
    state.seen = { rank: Math.max(seen()?.rank ?? -1, Number(old.rank) || -1, Progress.rankAt(Progress.workoutDays().length)), notes: { ...(old.notes || {}), ...(seen()?.notes || {}) }, known: [...new Set([...(old.known || []), ...(seen()?.known || [])])], recap: seen()?.recap || old.recap || null };
    skipPassed(notes);
    save();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && seen()) { offerRecap(); check(); } });

  return { shelf, present };
})();
