'use strict';
/* Asks for an access code the first time the app opens on a device, then
   remembers it there. This file holds a scrambled copy (a salted hash), so the
   code can't be read from it.

   What it does: keeps people who find the address out of the page.
   What it doesn't do: stop someone technical from getting around it. They would
   find an empty log, because workouts are only ever saved on his phone.

   To change the code, replace salt and hash, and seal notes.js again. Every
   device then asks for the new one.                                            */

const AccessCode = (() => {
  const salt = 'a3b97e09a58e3d696030bb2d9c6d1a72';
  const hash = '73f296ce5d7e5edba5e9896761e2e599383a30d2a023876c8fe11edd28f13386';
  const rounds = 300000;

  const bytes = hex => Uint8Array.from(hex.match(/../g), h => parseInt(h, 16));
  const tidy = text => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

  async function scramble(text, withSalt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(tidy(text)), 'PBKDF2', false, ['deriveBits']);
    const out = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: withSalt, iterations: rounds }, key, 256);
    return [...new Uint8Array(out)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const matches = async text => (await scramble(text, bytes(salt))) === hash;
  // A second key made from the same code. It opens the sealed text in notes.js.
  const noteKey = text => scramble(text, new TextEncoder().encode('notes ' + salt));

  // Shows the code screen. Resolves with the notes key once the right code is entered.
  function ask(inBrowser) {
    const form = document.getElementById('lock-form');
    const input = document.getElementById('lock-code');
    const error = document.getElementById('lock-error');
    document.getElementById('lock-hint').hidden = !inBrowser;
    document.getElementById('lock').hidden = false;
    document.body.classList.add('locked');
    return new Promise(resolve => {
      form.onsubmit = async e => {
        e.preventDefault();
        error.textContent = '';
        if (!tidy(input.value)) { error.textContent = 'Type the code first.'; return; }
        let ok = false, key;
        try {
          ok = await matches(input.value);
          if (ok) key = await noteKey(input.value);
        } catch (err) {
          console.error(err);
          error.textContent = 'The code could not be checked. Close the app and try again.';
          return;
        }
        if (!ok) { error.textContent = 'That code is not right.'; input.select(); return; }
        input.blur();
        resolve(key);
      };
    });
  }

  function open() {
    document.getElementById('lock').hidden = true;
    document.body.classList.remove('locked');
  }

  return { id: hash.slice(0, 16), ask, open };
})();
