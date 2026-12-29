'use strict';
/* Saves everything on the phone, in the browser's own database (IndexedDB).
   Every change is written straight away, one record per day.               */

const Store = (() => {
  const NAME = 'gym-log';
  let opening = null;
  let off = false;            // true when saved data could not be opened
  let pumping = false;
  const dirty = new Map();    // record key -> function returning the latest value
  let report = () => {};

  function open() {
    opening ??= new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Database did not answer')), 5000);
      const fail = err => { clearTimeout(timer); reject(err); };
      let req;
      try { req = indexedDB.open(NAME, 1); } catch (err) { return fail(err); }
      req.onupgradeneeded = () => {
        req.result.createObjectStore('days', { keyPath: 'date' });
        req.result.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onerror = () => fail(req.error);
      req.onsuccess = () => {
        clearTimeout(timer);
        const db = req.result;
        db.onclose = () => { opening = null; };
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
    });
    return opening;
  }

  // iPhones sometimes drop the database connection while the app is in the
  // background, so a failed attempt reconnects and tries once more.
  async function run(mode, work) {
    for (let attempt = 0; ; attempt++) {
      try {
        const db = await open();
        return await new Promise((resolve, reject) => {
          const t = db.transaction(['days', 'meta'], mode);
          const out = work(t);
          t.oncomplete = () => resolve(out);
          t.onerror = () => reject(t.error);
          t.onabort = () => reject(t.error || new Error('Save was cancelled'));
        });
      } catch (err) {
        opening = null;
        if (attempt) throw err;
      }
    }
  }

  async function pump() {
    if (pumping || off) return;
    pumping = true;
    while (dirty.size) {
      const batch = [...dirty];
      dirty.clear();
      try {
        await run('readwrite', t => {
          for (const [key, read] of batch) {
            const [store, id] = key.split('/');
            const value = read();
            if (value == null) t.objectStore(store).delete(id);
            else t.objectStore(store).put(value);
          }
        });
        report(true);
      } catch (err) {
        console.error('Could not save', err);
        for (const [key, read] of batch) if (!dirty.has(key)) dirty.set(key, read);
        report(false);
        break;
      }
    }
    pumping = false;
  }

  return {
    onStatus(fn) { report = fn; },
    async load() {
      try {
        const out = await run('readonly', t => ({
          days: t.objectStore('days').getAll(),
          meta: t.objectStore('meta').getAll(),
        }));
        const meta = Object.fromEntries(out.meta.result.map(m => [m.key, m.value]));
        return { days: out.days.result, meta };
      } catch (err) {
        // Never write over data that could not be read.
        console.error('Could not open saved workouts', err);
        off = true;
        return null;
      }
    },
    save(store, id, read) { dirty.set(store + '/' + id, read); return pump(); },
    retry: pump,
    get pending() { return dirty.size > 0 || pumping; },
  };
})();
