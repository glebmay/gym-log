# HunCody

A workout log that runs as a web app on an iPhone. No build step and no
libraries: these files are the whole app.

| File | What it does |
| --- | --- |
| `index.html` | The page and its dialogs |
| `styles.css` | Colors and layout. The colors are the names at the top |
| `exercises.js` | The ready-made exercise list, and which muscles count toward each group |
| `storage.js` | Saves to the phone |
| `lock.js` | Asks for the access code once per device |
| `app.js` | The log, exercise list, calendar and settings |
| `routines.js` | Saved routines and the "Next up" suggestion |
| `progress.js` | Records, charts, body map, ranks and the monthly recap |
| `body.js` | The shapes of the body figure |
| `celebrate.js` | What pops up and when |
| `notes.js` | Encrypted text, made with `tools/seal.mjs` |
| `sw.js` | Keeps a copy on the phone so it opens with no signal |
| `manifest.webmanifest`, `icons/` | Name and icon on the Home Screen |

## Run it on a computer

    cd gym-log
    python3 -m http.server 8000

Then open http://localhost:8000.

## Put it online

It needs a web address that starts with https. Any static host works, such as
GitHub Pages: put these files in a repository, then turn on Pages for it under
Settings, Pages. The code is public there, but workouts are not, because they
never leave the phone.

## Install it on the iPhone

1. Open the address in Safari.
2. Tap Share, then Add to Home Screen.
3. Open it from the icon before logging anything. The icon and Safari keep
   separate data.

## Updating

Change the files and put them online again. The phone picks up the new version
the next time the app opens with a connection, and saved workouts stay.
Two things must not change, because saved workouts depend on them:

- the ids in `exercises.js` (names are fine to change)
- the web address

## Where the data is

Only on the phone. Deleting the icon deletes the workouts, so use Settings,
Save a backup file now and then.
