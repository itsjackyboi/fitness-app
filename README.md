# Forever Workout

A training and nutrition log built as an installable iPhone web app. No Mac, no Xcode, no
Apple Developer account, no backend. Works fully offline once installed.

**Live:** https://itsjackyboi.github.io/fitness-app/

---

## Install it

1. Open the URL above **in Safari** (not Chrome — only Safari can install to the home screen).
2. Tap **Share** → **Add to Home Screen**.
3. Open it from the home-screen icon, not from Safari.

That last part is not cosmetic. iOS clears website storage for sites you haven't visited in
7 days — but **installed home-screen web apps are exempt**. Running it from the icon is what
keeps your log from disappearing. It also launches full-screen with no browser chrome.

## Prove it works before you trust it

Do this once, now, before you rely on it for a real session:

1. Log a test set — a weight and some reps, then tap the set number to mark it done.
2. Confirm the header says **"Saved and verified"**.
3. Force-quit from the app switcher (swipe up and flick the app away).
4. Reopen from the home-screen icon. **The set should still be there.**
5. Restart the phone entirely. Open it again. Still there.
6. Turn on airplane mode. Open it. It should load normally and still show your set.

If any of those fail, don't keep logging into it — export a backup and say so.

There's also a **Run a storage check** button in Settings that writes a test record, reads it
back and removes it. Use it any time you want to re-prove persistence, not just today.

---

## Why the last version lost data, and what's different

The previous version was an HTML artifact running inside a sandboxed iframe. It called
`storage.set()` and assumed it worked. When the write silently failed — which sandboxed
storage does — the app cheerfully reported "saved" and the session was gone on reopen.

Two things changed:

**1. Every write is verified.** `src/db.js` writes the record, waits for the transaction to
actually commit, then reads it back **in a separate transaction** and compares it field by
field. Only then does the indicator say "saved". Reading inside the writing transaction
would prove nothing — it sees the pending write whether or not it ever lands.

If verification fails, the indicator turns red and names the actual reason. It never reports
success it hasn't confirmed. There's an automated test for exactly this: the test harness
corrupts the read-back and asserts the app catches it.

**2. It's a real page at a real URL**, outside any sandbox, with IndexedDB instead of
`localStorage` — higher quota, structured data, and the storage that survives under the
home-screen exemption.

## Nothing is hardcoded to go stale

The old version had a fixed six-week calorie table calibrated against a bodyweight that was
already out of date. This one stores **no calorie or protein number at all**. They're
recomputed from your most recent logged bodyweight every time the screen draws:

- Mifflin-St Jeor BMR from your height, age and current weight
- × your activity multiplier → estimated maintenance
- ± the active block's offset (deficit for a cut, maintenance, surplus for a bulk)
- Protein at g per lb of current bodyweight

Log a new weight and the targets move the same second. It uses your **7-day average**, not
the morning's reading, because daily weight swings 3+ lb on water alone.

> **Worth knowing:** the defaults put a cut at roughly 2,650 kcal at 269 lb, where the old
> app said 1,900. The old figure implies a much lower activity multiplier (~1.22 vs the
> ×1.5 default here). If the old number was fitted to how you actually lost weight, it may
> be the better one — drop the multiplier in **Settings → You** to about 1.25 and you'll
> reproduce it. Either way, the app watches your actual trend and tells you if the number
> looks wrong (see below).

### It notices when the numbers are wrong

If your 7-day average isn't moving the way the active block expects — a cut that's stalled,
or dropping too fast — a note appears on Today with a concrete suggestion, once there's
enough data to mean something (two weeks, at least 8 weigh-ins). It's dismissible for a
week. It won't nag, and it never changes anything on its own.

---

## The split

| Day | Session |
|---|---|
| Mon | **Chest & Triceps** — flat and incline press, fly, side delts, two triceps |
| Tue | **Back & Biceps** — pull-up, pulldown, row, face pull, two biceps |
| Wed | **Cardio** — incline treadmill walk, zone 2, 30–45 min |
| Thu | **Legs** — split squat, RDL, leg extension, leg curl, calves, core |
| Fri | **Shoulders & Arms** — overhead press, laterals, curls, triceps, calves |
| Sat | **Extra** *(optional)* — goblet squat, hip thrust, leg curl, press, pulldown, core |
| Sun | **Cardio** *(optional)* — easy walk |

Shoulders and calves are spread across days rather than given a slot of their own: side
delts on chest day, rear delts on back day, press and laterals on Friday; calves on Thursday
and again Friday.

Days marked optional sit quiet on the Today screen instead of reading as missed. Which
session lands on which day, and which days are optional, are both editable in
**Settings → Training week**.

**Worth knowing:** this trains chest, back and legs once a week each, where the old
upper/lower split hit them twice. Frequency matters in a deficit. Friday gives delts and arms
a real second dose, and the optional Saturday leans posterior-chain and quad, so training
five days covers most of the gap. If your lifts start sliding mid-cut, making Saturday a
second legs day is the fix.

### Changing or reverting the split

**Settings → Session template** lists every saved lineup. The previous *Upper / Lower* split
is still there — tap *Use this* and everything reverts, instantly, with no data loss. Nothing
already logged changes either way: past sessions keep the exercises they were logged with.

Per-day changes (a swap because a machine was busy) never touch your template. *Save as my
default* is what promotes a change permanently.

---

## Training blocks

The calendar in **Plan** is the thing that replaced the fixed program. A block is a type
(Cut / Maintain / Bulk / Custom), a label, and a date range. Add, edit, delete and stack
them back to back for as long as you like — there is no "end of the program". The app works
the same in month one and month twelve.

One block is seeded: a six-week **Cut from Sunday 30 August to Saturday 10 October 2026**.
Nothing after it, deliberately — what comes next is yours to decide.

Any cut of **five weeks or more** automatically flags its final five days as a deload and
suggests cutting about a third of your sets while holding the weights. That's generalised
from the old plan's hardcoded week 6, so it applies to any block long enough to need it.

Days with no block scheduled fall back to maintenance numbers and say so.

---

## Reminders — what's real and what isn't

**What's built (Tier 1):** a banner at the top of Today showing whether today's scheduled
session has been logged — "not logged yet" / "in progress, 3 of 12 sets done" / "done". It
needs no setup, no permissions, no server, and it can't break. It's accurate the moment you
open the app.

**What's not built (Tier 2):** an actual push notification that buzzes your phone at 6pm
whether or not the app is open. iOS has supported Web Push for installed home-screen apps
since 16.4, so it's *possible* — but something has to send the push at the right time, and
GitHub Pages only serves static files. It would need a separate deployed backend: VAPID
keys, a subscription store, and a scheduled function on something like a Cloudflare Worker
with a cron trigger.

That's a second piece of always-on infrastructure whose failure modes are silent, in
exchange for a nudge you'd mostly get anyway from opening the app. It was left out on
purpose. If you want it later it's an additive change — nothing in the core app would need
to move, and its absence or failure could never affect logging.

---

## Backups

Real persistence should make this unnecessary. Keep doing it anyway.

**Trend → Copy backup text** puts your whole log on the clipboard. Paste it into Notes.
That's the whole ritual. (Copy is the primary path rather than the file download because
downloads are unreliable inside an installed iOS web app.)

Restoring is deliberately forgiving. You can paste text with headings, dates or notes
around the backup, or several backups at once, and it will find them. **Merge** is the
default — it combines with what you already have and never discards a session. **Replace
all** wipes first and makes you type REPLACE.

Backups from the **previous version of the app** import too. It detects the old format and
converts it, keeping the exercise ids, so your history isn't stranded.

CSV export is there too, for a spreadsheet.

---

## The rest of it

- **53 exercises** with how-to steps, cues and the common mistake for each, searchable.
- Per-session swap / add / remove / reorder, filtered by what equipment you mark unavailable
  that day. Reset to your template, or promote a swap to your new default.
- Last session's numbers as placeholders, with ▲ / = / ▼ the moment you beat, match or fall
  short of them.
- Rest timer with a **screen wake lock** so your phone doesn't lock between sets, and a
  sound when it ends. No vibration — iOS doesn't give web apps that. Cardio entries skip the
  timer entirely.
- Cardio logs **incline / minutes / RPE** instead of weight / reps / RIR, and charts total
  minutes rather than an estimated 1RM.
- Best-set and volume tracking per lift, with charts.
- Bodyweight and steps with a 7-day average and a step floor.
- lb/kg toggle (stored in pounds always, so switching never rewrites history), dark mode,
  custom exercises.

---

## Development

No build step, no framework, no bundler. Plain ES modules served as files. Edit and reload.

```sh
cd ..                       # serve the parent so the URL has the /fitness-app/ subpath
python3 -m http.server 8000
# → http://localhost:8000/fitness-app/

npm install                 # dev only, for the test harness
npm run verify              # 64 end-to-end checks in a real browser
npm run icons               # regenerate the PNG icons
```

`npm run verify` runs 64 checks driving Chromium against a subpath URL and checks persistence across reload
and browser restart, offline boot, the tolerant and legacy import paths, the write-failure
indicator, manifest/scope/icon resolution, and that a block can be added through the UI.

**What it can't check:** Chromium is not Safari. The iOS storage exemption, real Wake Lock
behaviour on a device, and Add to Home Screen itself can only be confirmed on the phone —
which is what the verification ritual at the top of this file is for.

### Layout

| Path | What it is |
|---|---|
| `src/db.js` | IndexedDB with verified writes — **the important one** |
| `src/state.js` | In-memory cache and the domain operations |
| `src/nutrition.js` | Mifflin-St Jeor, block offsets, trend detection |
| `src/blocks.js` | Calendar blocks, active-block resolution, deload |
| `src/backup.js` | Tolerant import, legacy migration, CSV |
| `src/data/exercises.js` | The 49-exercise library |
| `src/views/` | One file per screen |
| `sw.js` | Offline shell. Never touches your data |

Every path is relative, so it runs unchanged at a GitHub Pages subpath, at a domain root,
or on localhost.

### Deploying

Pushes to `main` serve straight from the repo root — no Actions workflow, nothing to wait
for. After changing any file in the precache list, bump `VERSION` in `sw.js` so installed
copies pick it up; the app shows an "Update available" chip rather than reloading under you
mid-workout.
