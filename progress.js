'use strict';
/* Personal records, charts, the body map, ranks and the monthly recap. */

const Progress = (() => {
  // For these, a lower number is the better one.
  const LESS_IS_BETTER = new Set(['assisted-pull-up']);

  const worked = entry => entry.sets.filter(s => s.done && !s.warm);
  const num = n => n.toLocaleString('en-US', { maximumFractionDigits: 1 });

  /* ----- History: every finished set, by exercise, oldest first ----- */

  let made = -1, sessions = new Map(), logged = [];
  function refresh() {
    if (made === rev) return;
    made = rev;
    sessions = new Map();
    logged = [...state.days.keys()].filter(isLogged).sort();
    for (const date of logged) {
      for (const entry of entriesOf(date)) {
        const sets = worked(entry);
        if (!sets.length) continue;
        if (!sessions.has(entry.ex)) sessions.set(entry.ex, []);
        const list = sessions.get(entry.ex);
        if (list.at(-1)?.date === date) list.at(-1).sets.push(...sets);
        else list.push({ date, type: entry.type, sets: [...sets] });
      }
    }
  }
  const historyOf = id => { refresh(); return sessions.get(id) || []; };
  const workoutDays = () => { refresh(); return logged; };

  /* ----- Personal records ----- */

  const top = (sets, f, less) => {
    const v = sets.map(s => getValue(s, f)).filter(x => x != null);
    return v.length ? (less ? Math.min(...v) : Math.max(...v)) : null;
  };

  // Which sets of this entry beat everything logged on earlier days.
  // Returns a map from set id to words like "150 lb, heaviest yet".
  function recordSets(entry, key) {
    const out = new Map();
    const past = historyOf(entry.ex).filter(h => h.date < key).flatMap(h => h.sets);
    if (!past.length) return out;                       // the first time sets the bar
    const { type } = entry;
    const less = LESS_IS_BETTER.has(entry.ex);
    const put = (sets, f, value, text) => { const s = sets.find(x => getValue(x, f) === value); if (s && !out.has(s.id)) out.set(s.id, text); };

    if (type === 'wr' || type === 'bw' || type === 'wt') {
      const count = type === 'wt' ? 's' : 'r';
      const load = s => getValue(s, 'w') ?? (type === 'bw' ? 0 : null);
      const now = worked(entry).filter(s => getValue(s, count) > 0 && load(s) != null);
      const then = past.filter(s => getValue(s, count) > 0 && load(s) != null);
      if (!now.length || !then.length) return out;
      const pick = less ? Math.min : Math.max;
      const best = pick(...now.map(load)), before = pick(...then.map(load));
      if (less ? best < before : best > before) {
        out.set(now.find(s => load(s) === best).id, less ? `${show(best)} ${state.unit}, least help yet` : `${type === 'bw' ? '+' : ''}${show(best)} ${state.unit}, heaviest yet`);
      }
      for (const w of new Set(now.map(load))) {
        const a = now.filter(s => load(s) === w), b = then.filter(s => load(s) === w);
        if (!b.length) continue;
        const most = top(a, count);
        if (most <= top(b, count)) continue;
        const what = type === 'wt' ? `${show(most)} seconds` : plural(most, 'rep');
        put(a, count, most, w ? `${what} at ${show(w)} ${state.unit}, ${type === 'wt' ? 'longest' : 'most'} yet` : `${what}, most yet`);
      }
    } else {
      const now = worked(entry);
      const f = type === 'time' ? 's' : now.some(s => s.d != null) ? 'd' : 'm';
      const best = top(now, f), before = top(past, f);
      const word = { s: 'seconds', d: distUnit(), m: 'minutes' }[f];
      if (best != null && before != null && best > before) put(now, f, best, `${show(best)} ${word}, ${f === 'd' ? 'farthest' : 'longest'} yet`);
    }
    return out;
  }

  const STAR = '<path fill="currentColor" stroke-linejoin="round" d="m12 4.2 2.4 4.9 5.4.8-3.9 3.8.9 5.3-4.8-2.5-4.8 2.5.9-5.3-3.9-3.8 5.4-.8z"/>';
  hooks.card.push((card, entry) => {
    const found = recordSets(entry, state.view);
    for (const [id, row] of card.parts.byId) {
      const on = found.has(id);
      if (row.classList.contains('record') === on) continue;
      row.classList.toggle('record', on);
      row.parts.tick.firstChild.replaceChildren(icon(on ? STAR : ICON.tick));
    }
    let line = card.parts.records;
    if (!line) {
      line = card.parts.records = el('p', { class: 'records' });
      card.parts.last.after(line);
    }
    line.hidden = !found.size;
    line.textContent = found.size ? `New record: ${[...found.values()].join(' and ')}` : '';
  });

  /* ----- What each kind of exercise is charted by ----- */

  // Estimated one-rep max (Epley). Only sets of 12 or fewer reps, since the
  // estimate gets unreliable above that.
  const oneRep = s => {
    const w = getValue(s, 'w'), r = getValue(s, 'r');
    return !w || !r || r > 12 ? null : r === 1 ? w : w * (1 + r / 30);
  };
  const maxOf = (sets, fn) => { const v = sets.map(fn).filter(x => x != null); return v.length ? Math.max(...v) : null; };

  function metricsFor(id, type) {
    const less = LESS_IS_BETTER.has(id);
    const weight = { name: less ? 'Least help' : type === 'bw' ? 'Added weight' : 'Top weight', unit: () => state.unit, of: sets => top(sets.filter(s => type !== 'wr' || s.r !== 0), 'w', less), less };
    const field = (f, name, unit) => ({ name, unit, of: sets => top(sets, f) });
    const list = {
      wr: less ? [weight] : [weight, { name: 'Estimated max', unit: () => state.unit, of: sets => { const m = maxOf(sets, oneRep); return m && Math.round(m); }, estimate: true }],
      bw: [field('r', 'Most reps', () => 'reps'), weight],
      time: [field('s', 'Longest', () => 'sec')],
      wt: [weight, field('s', 'Longest', () => 'sec')],
      cardio: [field('d', 'Distance', distUnit), field('m', 'Time', () => 'min')],
    }[type];
    const all = historyOf(id);
    return list.map(m => ({ ...m, points: all.map(h => ({ date: h.date, value: m.of(h.sets), sets: h.sets })).filter(p => p.value != null && (m.name !== 'Added weight' || p.value > 0)) }))
      .filter((m, i) => i === 0 || m.points.length > 0);
  }
  const best = m => m.points.reduce((a, p) => (!a || (m.less ? p.value < a.value : p.value > a.value) ? p : a), null);

  /* ----- Line chart ----- */

  const svg = (tag, attrs, ...kids) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
    node.append(...kids);
    return node;
  };
  function ticks(lo, hi) {
    if (lo === hi) { const by = Math.max(1, Math.abs(lo) * 0.1); lo -= by; hi += by; }
    const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw);
    const out = [];
    for (let v = Math.max(0, Math.floor(lo / step) * step); ; v += step) { out.push(Number(v.toFixed(6))); if (v >= hi) break; }
    return out;
  }

  function drawChart(box, points, onPick) {
    const width = box.clientWidth, height = 210;
    if (!width) return;
    const pad = { l: 44, r: 14, t: 12, b: 28 };
    const ys = ticks(Math.min(...points.map(p => p.value)), Math.max(...points.map(p => p.value)));
    const t0 = +dateOf(points[0].date), t1 = +dateOf(points.at(-1).date);
    const x = p => (t1 === t0 ? (pad.l + width - pad.r) / 2 : pad.l + (dateOf(p.date) - t0) / (t1 - t0) * (width - pad.l - pad.r));
    const y = v => height - pad.b - (v - ys[0]) / (ys.at(-1) - ys[0]) * (height - pad.t - pad.b);
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'chart', role: 'img', 'aria-label': `Chart from ${shortDate(points[0].date)} to ${shortDate(points.at(-1).date)}` });
    for (const v of ys) {
      const t = svg('text', { x: pad.l - 8, y: y(v) + 4, 'text-anchor': 'end' });
      t.textContent = num(v);
      root.append(svg('line', { x1: pad.l, x2: width - pad.r, y1: y(v), y2: y(v), class: 'gridline' }), t);
    }
    const label = (p, anchor, at) => { const t = svg('text', { x: at, y: height - 8, 'text-anchor': anchor }); t.textContent = fmt(p.date, t1 - t0 > 300 * 864e5 ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' }); root.append(t); };
    if (t1 === t0) label(points[0], 'middle', x(points[0]));
    else {
      label(points[0], 'start', pad.l);
      label(points.at(-1), 'end', width - pad.r);
      const gap = p => Math.min(x(p) - pad.l, width - pad.r - x(p));
      const mid = points.slice(1, -1).sort((a, b) => gap(b) - gap(a))[0];
      if (mid && gap(mid) > 100) label(mid, 'middle', x(mid));
    }
    const guide = svg('line', { y1: pad.t, y2: height - pad.b, class: 'guide' });
    root.append(guide, svg('path', { class: 'trend', d: points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p.value).toFixed(1)}`).join('') }));
    if (points.length <= 40) for (const p of points) root.append(svg('circle', { cx: x(p), cy: y(p.value), r: 4, class: 'dot' }));
    const mark = svg('circle', { r: 7, class: 'mark' });
    root.append(mark);
    const pick = p => {
      mark.setAttribute('cx', x(p)); mark.setAttribute('cy', y(p.value));
      guide.setAttribute('x1', x(p)); guide.setAttribute('x2', x(p));
      onPick(p);
    };
    const near = e => {
      const at = e.clientX - root.getBoundingClientRect().left;
      pick(points.reduce((a, p) => (Math.abs(x(p) - at) < Math.abs(x(a) - at) ? p : a)));
    };
    root.addEventListener('pointerdown', near);
    root.addEventListener('pointermove', near);
    box.replaceChildren(root);
    pick(points.at(-1));
  }

  function spark(points) {
    const last = points.slice(-12), w = 76, h = 30;
    if (last.length < 2) return el('span', { class: 'spark' });
    const v = last.map(p => p.value), lo = Math.min(...v), hi = Math.max(...v);
    const xy = last.map((p, i) => [4 + i / (last.length - 1) * (w - 8), hi === lo ? h / 2 : h - 5 - (p.value - lo) / (hi - lo) * (h - 10)]);
    const root = svg('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'spark', 'aria-hidden': 'true' },
      svg('path', { class: 'trend', d: xy.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') }),
      svg('circle', { class: 'dot', cx: xy.at(-1)[0], cy: xy.at(-1)[1], r: 3.5 }));
    return root;
  }

  /* ----- One exercise ----- */

  const RANGES = [['3 months', 92], ['1 year', 366], ['All', Infinity]];
  const view = { id: null, metric: 0, range: 'All', all: false };

  function openDetail(id) {
    Object.assign(view, { id, metric: 0, range: 'All', all: false });
    openDialog($('#detail'));
    drawDetail();
    $('#detail-body').scrollTop = 0;
  }
  hooks.exercise.push(id => { openDetail(id); });

  const chipRow = (labels, on, act, name) => el('div', { class: 'chips flat', role: 'group', 'aria-label': name },
    ...labels.map((text, i) => el('button', { text, 'aria-pressed': String(on(i)), onclick: () => { act(i); drawDetail(); } })));

  function drawDetail() {
    const ex = findExercise(view.id);
    const history = historyOf(view.id);
    $('#detail-title').textContent = ex?.name || 'Exercise';
    $('#detail-sub').textContent = history.length ? plural(history.length, 'workout') : '';
    const body = $('#detail-body');
    if (!history.length) {
      body.replaceChildren(el('div', { class: 'empty' }, el('h2', { text: 'Nothing to chart yet' }), el('p', { text: 'Finish a set of this exercise and it will show up here.' })));
      return;
    }
    const type = history[0].type;
    const metrics = metricsFor(view.id, type);
    const m = metrics[view.metric];
    const span = Routines.daysBetween(history[0].date, todayKey());
    const reach = RANGES.find(r => r[0] === view.range)[1];
    let points = m.points.filter(p => Routines.daysBetween(p.date, todayKey()) <= reach);
    if (!points.length) points = m.points.slice(-1);

    const readout = el('div', { class: 'readout', 'aria-live': 'polite' });
    const box = el('div', { class: 'chartbox' });
    const parts = [];
    if (metrics.length > 1) parts.push(chipRow(metrics.map(x => x.name), i => i === view.metric, i => { view.metric = i; }, 'What to chart'));
    if (points.length) parts.push(el('section', { class: 'card' }, readout, box, points.length === 1 ? el('p', { class: 'hint', text: 'The line starts with the next workout.' }) : null, m.estimate ? el('p', { class: 'hint', text: 'The most you could probably lift once, estimated from weight and reps.' }) : null));
    if (span > 92) parts.push(chipRow(RANGES.map(r => r[0]), i => RANGES[i][0] === view.range, i => { view.range = RANGES[i][0]; }, 'Time range'));

    const bests = metrics.map(x => [x, best(x)]).filter(([, p]) => p);
    parts.push(el('h3', { text: 'Personal records' }), el('section', { class: 'card facts' }, ...bests.map(([x, p]) =>
      el('div', {}, el('span', { text: x.name }), el('b', { text: `${num(p.value)} ${x.unit()}` }), el('small', { text: shortDate(p.date) })))));

    const rows = [...history].reverse();
    parts.push(el('h3', { text: 'Every workout' }), el('section', { class: 'card facts' }, ...rows.slice(0, view.all ? undefined : 10).map(h =>
      el('div', {}, el('span', { text: shortDate(h.date) }), el('p', { text: h.sets.map(s => setText(s, h.type)).join(', ') })))));
    if (!view.all && rows.length > 10) parts.push(el('button', { class: 'new', text: `Show all ${rows.length}`, onclick: () => { view.all = true; drawDetail(); } }));

    body.replaceChildren(...parts);
    if (points.length) {
      drawChart(box, points, p => readout.replaceChildren(el('b', { text: `${num(p.value)} ${m.unit()}` }), el('span', { text: `${shortDate(p.date)}: ${p.sets.map(s => setText(s, type)).join(', ')}` })));
    }
  }

  /* ----- Body map ----- */

  const FULL_BODY = ['Glutes', 'Hamstrings', 'Quads', 'Upper back'];     // swings, cleans and carries
  function muscleSets(days) {
    const from = addDays(todayKey(), 1 - days), out = new Map();
    for (const key of state.days.keys()) {
      if (key < from || key > todayKey()) continue;
      for (const entry of entriesOf(key)) {
        const n = worked(entry).length, { muscle } = exerciseOf(entry);
        for (const m of muscle === 'Full body' ? FULL_BODY : [muscle]) if (n) out.set(m, (out.get(m) || 0) + n);
      }
    }
    return out;
  }
  const level = n => (!n ? 0 : n < 5 ? 1 : n < 10 ? 2 : 3);

  function bodyMap() {
    const sets = muscleSets(7);
    const missed = Routines.SPLIT.filter(g => !GROUPS[g].some(m => sets.get(m)));
    const summary = !sets.size ? 'Nothing trained in the last 7 days.'
      : missed.length ? `Not trained yet: ${missed.join(', ')}.` : 'Every muscle group trained.';
    const caption = el('p', { class: 'caption', 'aria-live': 'polite', text: summary });
    const figure = (shapes, name) => {
      const half = flip => svg('g', { transform: flip ? 'translate(120 0) scale(-1 1)' : null },
        svg('path', { d: BODY.outline, class: 'skin' }),
        ...Object.entries(shapes).map(([key, d]) => {
          const muscle = key === 'Abs2' ? 'Abs' : key === 'Shin' ? 'Calves' : key;
          const n = sets.get(muscle) || 0;
          const path = svg('path', { d, class: `m m${level(n)}` });
          path.addEventListener('click', () => { caption.textContent = `${muscle}: ${n ? plural(n, 'set') : 'not trained'} in the last 7 days.`; });
          return path;
        }),
        ...(shapes === BODY.front ? [svg('path', { d: BODY.lines, class: 'lines' })] : []));
      return el('figure', {}, svg('svg', { viewBox: '10 -12 100 252', role: 'img', 'aria-label': `${name} of the body. ${summary}` },
        svg('ellipse', { cx: 60, cy: 19, rx: 10, ry: 13, class: 'skin' }), half(false), half(true),
        svg('g', { class: 'hat' }, svg('path', { d: BODY.hat.crown }), svg('path', { d: BODY.hat.crease, class: 'crease' }), svg('path', { d: BODY.hat.band, class: 'band' }), svg('path', { d: BODY.hat.brim, class: 'brim' }))), el('figcaption', { text: name }));
    };
    return el('section', { class: 'card body' },
      el('div', { class: 'figures' }, figure(BODY.front, 'Front'), figure(BODY.back, 'Back')),
      caption,
      el('div', { class: 'key' }, ...[['1 to 4 sets', 1], ['5 to 9', 2], ['10 or more', 3]].map(([text, n]) => el('span', {}, el('i', { class: 'k' + n }), text))));
  }

  /* ----- Ranks ----- */

  // [workouts needed, name, plate color, ink]
  const RANKS = [
    [1, 'Cody in Training', '#8b9099', '#fff'],
    [5, 'Cody 2.0', '#f1f0ec', '#16181c'],
    [10, 'Codyceps', '#2c8a55', '#fff'],
    [25, 'Swole Cody', '#e3a60c', '#16181c'],
    [50, 'CodyBuilder', '#1f47c8', '#fff'],
    [75, 'Codzilla', '#c62f2a', '#fff'],
    [100, 'Certified HunkCody', '#16181c', '#fff'],
    [150, 'Big Daddy Cody', '#6b3fb0', '#fff'],
    [200, 'Greek God Cody', '#a8552a', '#fff'],
    [300, 'Hunkanator Cody', '#c4a24a', '#16181c'],
    [500, 'Ultimate Warmachine Cody', '#0d2170', '#ffd56b'],
  ];
  const rankAt = n => RANKS.findLastIndex ? RANKS.findLastIndex(r => n >= r[0]) : RANKS.reduce((a, r, i) => (n >= r[0] ? i : a), -1);

  // A weight plate with the number of workouts on it.
  function plate(rank, size) {
    const [need, , color, ink] = rank;
    const t = svg('text', { x: 50, y: 40, 'text-anchor': 'middle', fill: ink, class: 'plate-num' });
    t.textContent = need;
    return svg('svg', { viewBox: '0 0 100 100', width: size, height: size, class: 'plate', 'aria-hidden': 'true' },
      svg('circle', { cx: 50, cy: 50, r: 48, fill: color, stroke: 'var(--line)', 'stroke-width': 1 }),
      svg('circle', { cx: 50, cy: 50, r: 41, fill: 'none', stroke: ink, 'stroke-opacity': .35, 'stroke-width': 1.6 }),
      svg('circle', { cx: 50, cy: 58, r: 10.5, fill: '#d6d8dc', stroke: '#00000033', 'stroke-width': 1 }),
      svg('circle', { cx: 50, cy: 58, r: 5.5, fill: '#44474d' }), t);
  }

  // Weeks in a row with a workout. This week counts once it has one.
  function streak() {
    const weeks = new Set(workoutDays().map(startOfWeek));
    let week = startOfWeek(todayKey()), n = 0;
    if (!weeks.has(week)) week = addDays(week, -7);
    while (weeks.has(week)) { n++; week = addDays(week, -7); }
    return n;
  }

  function rankCard() {
    const n = workoutDays().length, at = rankAt(n), next = RANKS[at + 1], weeks = streak();
    const from = at < 0 ? 0 : RANKS[at][0];
    return el('section', { class: 'card rank' },
      at < 0 ? null : plate(RANKS[at], 84),
      el('div', {},
        el('h2', { text: at < 0 ? 'No rank yet' : RANKS[at][1] }),
        el('p', { text: `${plural(n, 'workout')} logged${weeks > 1 ? `, ${weeks} weeks in a row` : ''}` }),
        next ? el('div', { class: 'meter' }, el('i', { style: `width:${Math.max(4, (n - from) / (next[0] - from) * 100)}%` })) : null,
        el('p', { class: 'hint', text: next ? `Next rank in ${plural(next[0] - n, 'workout')}` : 'Top rank reached' })));
  }

  /* ----- Progress screen ----- */

  function openProgress() {
    openDialog($('#progress'));
    drawProgress();
    $('#progress-body').scrollTop = 0;
  }
  function drawProgress() {
    refresh();
    const today = todayKey();
    const parts = [rankCard(), el('h3', { text: 'Last 7 days' }), bodyMap()];

    const order = Routines.order(addDays(today, 1));
    if (order.some(o => o.date)) {
      parts.push(el('h3', { text: 'Since each muscle group' }), el('section', { class: 'card facts' }, ...order.map(o =>
        el('div', {}, el('span', { text: groupDay(o.group) }), el('b', { text: o.date ? Routines.ago(Routines.daysBetween(o.date, today)).replace(/^[ty]/, c => c.toUpperCase()) : 'Not logged yet' })))));
    }

    const months = [...new Set(workoutDays().map(d => d.slice(0, 7)))];
    if (months.length) {
      const m = months.at(-1);
      parts.push(el('button', { class: 'recap-link', onclick: () => openRecap(m) },
        el('span', { text: `${fmt(m + '-01', { month: 'long' })} recap` }), el('small', { text: m === today.slice(0, 7) ? 'So far this month' : 'The whole month' }), icon('<path d="M9.5 5.5 16 12l-6.5 6.5"/>')));
    }

    const items = [...sessions].map(([id, h]) => ({ id, h, ex: findExercise(id) })).filter(x => x.ex)
      .sort((a, b) => (a.h.at(-1).date < b.h.at(-1).date ? 1 : -1));
    if (items.length) {
      parts.push(el('h3', { text: 'Exercises' }), el('div', {}, ...items.map(({ id, h, ex }, i) => {
        const m = metricsFor(id, h[0].type)[0], p = best(m);
        return el('div', { class: 'item' + (i ? '' : ' first') + (i === items.length - 1 ? ' end' : '') },
          el('button', { class: 'pick', onclick: () => openDetail(id) },
            el('span', { text: ex.name }, el('small', { text: p ? `Best ${num(p.value)} ${m.unit()}` : plural(h.length, 'workout') })), spark(m.points)));
      })));
    } else {
      parts.push(el('p', { class: 'none', text: 'Charts and records appear here after the first finished set.' }));
    }
    parts.push(...(typeof Celebrate === 'undefined' ? [] : Celebrate.shelf()));
    $('#progress-body').replaceChildren(...parts);
  }
  $('#progress-btn').onclick = openProgress;

  /* ----- Monthly recap ----- */

  // Rough real-world weights in kg, just for fun.
  const THINGS = [['golden retriever', 30], ['giant panda', 100], ['grand piano', 450], ['hippo', 1500], ['elephant', 6000], ['blue whale', 140000]];
  function compare(kg) {
    const thing = [...THINGS].reverse().find(t => kg / t[1] >= 2);
    return thing ? `About ${Math.round(kg / thing[1]).toLocaleString('en-US')} ${thing[0]}s.` : null;
  }

  function monthStats(m) {
    const days = workoutDays().filter(d => d.startsWith(m));
    const out = { days: days.length, sets: 0, weight: 0, records: 0, distance: 0, heaviest: null, jump: null };
    const groups = new Map(), lifts = new Set();
    for (const key of days) {
      const g = dayGroup(key);
      if (g) groups.set(g, (groups.get(g) || 0) + 1);
      for (const entry of entriesOf(key)) {
        const done = doneSets(entry);
        out.sets += done.length;
        out.records += recordSets(entry, key).size;
        if (entry.type === 'cardio') for (const s of done) out.distance += getValue(s, 'd') || 0;
        if (entry.type !== 'wr' || LESS_IS_BETTER.has(entry.ex)) continue;
        lifts.add(entry.ex);
        for (const s of done) {
          const w = getValue(s, 'w'), r = getValue(s, 'r');
          if (!w || !r) continue;
          out.weight += w * r;
          if (!s.warm && (!out.heaviest || w > out.heaviest.w)) out.heaviest = { w, name: exerciseOf(entry).name };
        }
      }
    }
    out.group = [...groups].sort((a, b) => b[1] - a[1])[0] || null;
    for (const id of lifts) {
      const h = historyOf(id);
      const before = top(h.filter(x => x.date < m + '-01').flatMap(x => x.sets), 'w');
      const during = top(h.filter(x => x.date.startsWith(m)).flatMap(x => x.sets), 'w');
      if (before && during > before && (!out.jump || (during - before) / before > out.jump.part)) out.jump = { part: (during - before) / before, by: during - before, name: findExercise(id)?.name };
    }
    return out;
  }

  let recapMonth = null;
  function openRecap(m) {
    recapMonth = m;
    drawRecap();
    openDialog($('#recap'));
  }
  const shift = (m, by) => { const d = dateOf(m + '-01'); d.setMonth(d.getMonth() + by); return keyOf(d).slice(0, 7); };
  function drawRecap() {
    const m = recapMonth, now = todayKey().slice(0, 7), s = monthStats(m), before = monthStats(shift(m, -1));
    const name = fmt(m + '-01', { month: 'long' }), prevName = fmt(shift(m, -1) + '-01', { month: 'long' });
    $('#recap-title').textContent = m.slice(0, 4) === now.slice(0, 4) ? name : `${name} ${m.slice(0, 4)}`;
    $('#recap-prev').disabled = !workoutDays().some(d => d < m + '-01');
    $('#recap-next').disabled = m >= now;
    const body = $('#recap-body');
    body.scrollTop = 0;
    if (!s.days) { body.replaceChildren(el('div', { class: 'big' }, el('b', { text: '0' }), el('p', { text: m === now ? 'No workouts yet this month.' : 'No workouts this month.' }))); return; }
    const change = s.days - before.days;
    const kg = state.unit === 'kg' ? s.weight : s.weight * 0.45359237;
    const parts = [el('div', { class: 'big' }, el('b', { text: s.days }), el('p', { text: `${s.days === 1 ? 'workout' : 'workouts'}${m === now ? ' so far' : ''}` }),
      before.days && m !== now ? el('small', { text: change > 0 ? `${change} more than ${prevName}` : change < 0 ? `${-change} fewer than ${prevName}` : `Same as ${prevName}` }) : null)];
    if (s.weight) parts.push(el('div', { class: 'big' }, el('b', { text: Math.round(s.weight).toLocaleString('en-US') }), el('p', { text: `${state.unit} lifted in total` }), compare(kg) ? el('small', { text: compare(kg) }) : null));
    const facts = [
      ['Sets finished', num(s.sets)],
      s.group && ['Most trained', `${s.group[0]}, ${plural(s.group[1], 'day')}`],
      ['New records', num(s.records)],
      s.heaviest && ['Heaviest lift', `${s.heaviest.name}, ${num(s.heaviest.w)} ${state.unit}`],
      s.jump && ['Biggest jump', `${s.jump.name}, up ${num(s.jump.by)} ${state.unit}`],
      s.distance > 0 && ['Cardio distance', `${num(s.distance)} ${distUnit()}`],
    ].filter(Boolean);
    parts.push(el('dl', {}, ...facts.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v })))));
    body.replaceChildren(...parts);
  }
  $('#recap-prev').onclick = () => { recapMonth = shift(recapMonth, -1); drawRecap(); };
  $('#recap-next').onclick = () => { recapMonth = shift(recapMonth, 1); drawRecap(); };

  for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
  let wide = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== wide && $('#detail').open) drawDetail(); wide = window.innerWidth; });

  return { RANKS, rankAt, plate, recordSets, workoutDays, historyOf, streak, openRecap, monthStats, muscleSets, metricsFor, drawProgress, shift };
})();
