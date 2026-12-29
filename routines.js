'use strict';
/* Saved routines, and the "Next up" suggestion on an empty day. */

const Routines = (() => {
  // The groups he trains on separate days, in the order suggested to a new user.
  const SPLIT = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Abs', 'Legs'];

  const save = () => saveMeta('routines', () => state.routines);
  const known = ids => ids.filter(findExercise);

  function mainGroup(ids) {
    const totals = new Map();
    for (const id of known(ids)) {
      const g = groupOf(findExercise(id));
      if (g) totals.set(g, (totals.get(g) || 0) + 1);
    }
    if (totals.size > 1) totals.delete('Cardio');
    return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }

  // Adds a list of exercises to the day on screen, skipping any already there.
  function addAll(ids) {
    const key = state.view;
    const added = known(ids).filter(id => !entriesOf(key).some(e => e.ex === id)).map(id => addExercise(id, key));
    drawLog();
    window.scrollTo(0, 0);
    if (!added.length) { toast('Those exercises are already on this day.'); return; }
    toast(`${plural(added.length, 'exercise')} added`, 'Undo', () => {
      const list = entriesOf(key);
      for (const entry of added) {
        const at = list.indexOf(entry);
        if (at >= 0 && !entry.sets.some(s => s.done)) list.splice(at, 1);
      }
      saveDay(key);
      drawLog();
    });
  }

  /* ----- Next up ----- */

  // When each group last had its own day, looking back from a given day.
  function lastDays(before) {
    const out = new Map();
    for (const key of [...state.days.keys()].filter(k => k < before).sort().reverse()) {
      const g = dayGroup(key);
      if (g && !out.has(g)) out.set(g, key);
    }
    return out;
  }
  // Groups with no day yet come first, then the one left longest.
  function order(before) {
    const last = lastDays(before);
    return SPLIT.map(group => ({ group, date: last.get(group) || '' })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }
  const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 864e5);
  const ago = n => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

  function planFor({ group, date }) {
    const routine = state.routines.find(r => mainGroup(r.items) === group);
    if (routine) return { text: `Adds your ${routine.name} routine, ${plural(known(routine.items).length, 'exercise')}.`, go: () => addAll(routine.items) };
    const ids = date ? known([...new Set(entriesOf(date).filter(e => doneSets(e).length).map(e => e.ex))]) : [];
    if (ids.length) return { text: `Adds the ${plural(ids.length, 'exercise')} from ${shortDate(date)}.`, go: () => addAll(ids) };
    return { text: `Opens the ${groupDay(group).replace(/ day$/, '').toLowerCase()} exercises so you can pick.`, go: () => openPicker({ group }) };
  }

  let skip = 0, skipDay = '';
  function nextCard() {
    if (skipDay !== state.view) { skip = 0; skipDay = state.view; }
    const list = order(state.view);
    const pick = list[skip % list.length];
    const plan = planFor(pick);
    return el('section', { class: 'card next' },
      el('p', { class: 'meta', text: 'Next up' }),
      el('h2', { text: groupDay(pick.group) }),
      el('p', { text: pick.date ? `Last done ${ago(daysBetween(pick.date, state.view))}. ${plan.text}` : `Not logged yet. ${plan.text}` }),
      el('div', { class: 'pair' },
        el('button', { class: 'primary small', text: 'Start', onclick: plan.go }),
        el('button', { class: 'quiet', text: 'Show another', onclick: () => { skip++; drawLog(); } })));
  }

  function routineList() {
    const items = state.routines.map((r, i) => {
      const pick = el('button', { class: 'pick', onclick: () => addAll(r.items) },
        el('span', { text: r.name }, el('small', { text: plural(known(r.items).length, 'exercise') })), el('i', {}, icon(ICON.plus)));
      return el('div', { class: 'item' + (i === 0 ? ' first' : '') + (i === state.routines.length - 1 ? ' end' : '') }, pick,
        el('button', { class: 'edit', text: 'Edit', 'aria-label': `Edit ${r.name}`, onclick: () => openEditor(r) }));
    });
    return el('section', { class: 'routines' }, el('h3', { text: 'Your routines' }), ...items,
      el('button', { class: 'new', text: 'New routine', onclick: () => openEditor({ name: '', items: [] }) }));
  }

  hooks.emptyDay.push(nodes => (state.view >= todayKey() ? [nextCard(), routineList()] : [...nodes, routineList()]));

  /* ----- Save a day as a routine ----- */

  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  hooks.dayEnd.push(() => {
    const ids = [...new Set(entriesOf(state.view).map(e => e.ex))];
    if (ids.length < 2 || state.routines.some(r => same(known(r.items), ids))) return [];
    const group = mainGroup(ids);
    const near = state.routines.find(r => group && mainGroup(r.items) === group);
    const fresh = () => openEditor({ name: near || !group ? '' : groupDay(group), items: ids });
    return [el('button', {
      class: 'new', text: 'Save as a routine',
      onclick: () => (near
        ? menu('Save these exercises', [[`Update ${near.name}`, () => openEditor({ ...near, items: ids })], ['Save as a new routine', fresh], ['Cancel', () => {}]])
        : fresh()),
    })];
  });

  /* ----- Editor: works on a copy until Save ----- */

  let draft = null;
  function openEditor(routine) {
    draft = { id: routine.id || null, name: routine.name, items: known(routine.items) };
    $('#routine-title').textContent = draft.id ? 'Edit routine' : 'New routine';
    $('#routine-name').value = draft.name;
    $('#routine-delete').hidden = !draft.id;
    $('#routine-error').hidden = true;
    drawItems();
    openDialog($('#routine'));
  }
  function drawItems() {
    $('#routine-items').replaceChildren(...draft.items.map((id, i) => {
      const ex = findExercise(id);
      return el('div', { class: 'line' }, el('span', { text: ex.name }),
        el('button', { class: 'icon dark', 'aria-label': `Move ${ex.name} up`, disabled: i === 0, onclick: () => { draft.items.splice(i, 1); draft.items.splice(i - 1, 0, id); drawItems(); } }, icon('<path d="m6 14.5 6-6 6 6"/>')),
        el('button', { class: 'icon dark', 'aria-label': `Take out ${ex.name}`, onclick: () => { draft.items.splice(i, 1); drawItems(); } }, icon('<path d="M7 7l10 10M17 7 7 17"/>')));
    }));
  }
  $('#routine-add').onclick = () => {
    draft.name = $('#routine-name').value;
    openPicker({
      group: mainGroup(draft.items) || 'All',
      target: {
        label: 'For this routine',
        has: id => draft.items.includes(id),
        toggle: id => { const at = draft.items.indexOf(id); if (at < 0) draft.items.push(id); else draft.items.splice(at, 1); },
        done: drawItems,
      },
    });
  };
  $('#routine-save').onclick = () => {
    const name = $('#routine-name').value.trim().replace(/\s+/g, ' ');
    const error = !name ? 'Give the routine a name.' : !draft.items.length ? 'Add at least one exercise.' : '';
    $('#routine-error').textContent = error;
    $('#routine-error').hidden = !error;
    if (error) return;
    const old = state.routines.find(r => r.id === draft.id);
    if (old) Object.assign(old, { name, items: draft.items });
    else state.routines.push({ id: newId(), name, items: draft.items });
    save();
    $('#routine').close();
    drawLog();
    toast(`${name} saved`);
  };
  $('#routine-cancel').onclick = () => $('#routine').close();
  $('#routine-delete').onclick = () => {
    const at = state.routines.findIndex(r => r.id === draft.id);
    const [gone] = state.routines.splice(at, 1);
    save();
    $('#routine').close();
    drawLog();
    toast(`${gone.name} deleted`, 'Undo', () => { state.routines.splice(at, 0, gone); save(); drawLog(); });
  };

  return { SPLIT, order, daysBetween, ago };
})();
