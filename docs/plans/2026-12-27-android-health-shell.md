# Android Health Shell Implementation Plan

Status: **applied** 2026-12-29, in #605 (`40221fb`) and #609 (`79ade5c`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Android app that shows the live site and, in Summary, the last 7 days of steps, heart rate and sleep from Health Connect.

**Architecture:** `mobile/` is a Capacitor project whose WebView loads the deployed site. The site itself holds the card: it renders only when the native bridge is present, loads the health plugin as a lazy chunk, and keeps every reading in React state.

**Tech Stack:** Capacitor 9.2.0, `@capgo/capacitor-health` 9.0.1, React 19, Vitest.

**Spec:** [docs/specs/2026-12-27-android-health-shell-design.md](../specs/2026-12-27-android-health-shell-design.md)

## Global Constraints

- Two PRs. PR 1 (Tasks 1 and 2) is the shell; PR 2 (Tasks 3 to 5) is the card. **Task 2 is a gate: if the spike fails, stop and ask the owner.** Commit, push and merge only with the owner's go-ahead; merging `main` deploys.
- Run commands from `D:/ai-workout` (capital `D:`), or from `D:/ai-workout/mobile` where a step says so.
- Exact versions, the newest that were 14 days old on 2026-12-27: `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` `9.2.0`; `@capgo/capacitor-health` `9.0.1`.
- The site is `https://ai-workout-o7w6.onrender.com`. The app id is `app.path.fitness`, the app name `PATH`.
- Health permissions: `READ_STEPS`, `READ_HEART_RATE`, `READ_SLEEP`, and no other.
- Health readings are never sent, saved, stored in the browser or logged.
- `mobile/` is not an npm workspace. CI and the Docker image never install it.
- Every new source file opens with a header comment of one to four lines, and every export has a `/** */` summary.
- Commit messages end with `Co-Authored-By: claude-flow <ruv@ruv.net>`.

**Order changed, 2026-12-27:** the owner put the phone check (Task 2) off to an Android
emulator, and Tasks 3 to 5 were built first, on the same branch, uncommitted. If the bridge
fails in Task 2, the card may need rework or be dropped.

**Task 2 run on an emulator, 2026-12-28:** Android 15 (API 35), Android System WebView
124 and, after it updated itself mid-run, 159. The bridge answered on first load and again
under the service worker. The permission sheet listed steps, heart rate and sleep and no
write. Allowing, refusing (by revoking), the settings button, the privacy page and refresh
worked. No reading was tested: the emulator holds no health data. Built from the command
line (JDK 21, SDK 37), not Android Studio. The run found that the app declared no location
permission, so the weather and air quality cards could not get a position; approximate
location was added.

**Card changed, 2026-12-27:** after seeing it, the owner asked for it to connect by itself,
with no Disconnect, and for the same refresh button as the other Summary cards
(`RefreshButton.jsx`). The card and hook code in Tasks 4 and 5 is the earlier version; the
spec and the source are current. Both planned PRs went up as one.

## Known limits, to tell the owner

- Offline, the card says it could not load: its chunk is left out of the precache so browsers never fetch it.
- Connecting Strava from inside the app opens the phone's browser and does not return to the app. Connect it in a browser.
- The PDF export may not download from a WebView. Check it by hand; it is not part of this work.
- Sleep is the length of the recorded sessions, so time awake inside a session counts.
- Dependabot and `audit-ci` do not read `mobile/package-lock.json`.

## File Structure

| File                                                           | Responsibility                                     |
| -------------------------------------------------------------- | -------------------------------------------------- |
| `mobile/package.json`, `mobile/package-lock.json`              | The shell's own dependencies                       |
| `mobile/capacitor.config.json`                                 | Which site to load; bridge logging off             |
| `mobile/www/index.html`, `mobile/www/privacypolicy.html`       | The two bundled pages                              |
| `mobile/android/`                                              | Generated Android project, with an edited manifest |
| `scripts/__tests__/mobile-shell.test.mjs`                      | The permissions, the config and the version match  |
| `client/src/pages/dashboard/lib/healthDays.js`                 | Day list and per-day sums, pure                    |
| `client/src/pages/dashboard/hooks/useHealthConnect.js`         | The plugin calls and the card's state              |
| `client/src/pages/dashboard/components/HealthCard.jsx`, `.css` | What the card shows                                |
| `client/src/pages/dashboard/components/HealthSection.jsx`      | Renders the card only inside the app               |

---

### Task 1: The shell

**Files:**

- Create: `mobile/package.json`, `mobile/capacitor.config.json`, `mobile/www/index.html`, `mobile/www/privacypolicy.html`, `mobile/android/` (generated), `scripts/__tests__/mobile-shell.test.mjs`
- Modify: `mobile/android/app/src/main/AndroidManifest.xml`, `eslint.config.js`, `.prettierignore`, `.dockerignore`

**Interfaces:**

- Produces: an installable debug app whose pages have `window.Capacitor.Plugins.Health`.

Done 2026-12-27, not yet committed. Two changes from the steps below: the test reads the
manifest inside each test that needs it, and the two sample Java tests Capacitor generated are
deleted (one asserted another app id).

- [x] **Step 1: Branch**

```bash
git checkout -b feat/android-shell
```

- [x] **Step 2: Write the failing test**

`scripts/__tests__/mobile-shell.test.mjs`:

```js
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file) => readFileSync(path.join(repoRoot, file), "utf8");

const ALLOWED = ["READ_HEART_RATE", "READ_SLEEP", "READ_STEPS"];

// The health permissions a manifest names, split by whether the merger keeps
// or removes each.
const healthPermissions = (xml) => {
  const kept = [];
  const removed = [];
  for (const [tag, name] of xml.matchAll(
    /<uses-permission\s[^>]*?android\.permission\.health\.([A-Z0-9_]+)"[^>]*>/g
  )) {
    (tag.includes('tools:node="remove"') ? removed : kept).push(name);
  }
  return { kept: kept.sort(), removed };
};

describe("the Android shell", () => {
  const manifest = read("mobile/android/app/src/main/AndroidManifest.xml");

  test("asks to read steps, heart rate and sleep, and nothing else", () => {
    const { kept, removed } = healthPermissions(manifest);
    expect(kept).toEqual(ALLOWED);
    expect(removed).toContain("WRITE_STEPS");
    expect(removed).toContain("READ_EXERCISE");
  });

  test("keeps the signed-in session out of device backups", () => {
    expect(manifest).toContain('android:allowBackup="false"');
  });

  test("loads only the live site, with bridge logging off", () => {
    const config = JSON.parse(read("mobile/capacitor.config.json"));
    expect(config.server).toEqual({ url: "https://ai-workout-o7w6.onrender.com" });
    // Capacitor logs each plugin result to the console, which Sentry records.
    expect(config.loggingBehavior).toBe("none");
  });

  test("the detector tells a removed permission from a kept one", () => {
    const xml =
      '<uses-permission android:name="android.permission.health.READ_STEPS" />' +
      '<uses-permission android:name="android.permission.health.WRITE_STEPS" tools:node="remove" />';
    expect(healthPermissions(xml)).toEqual({ kept: ["READ_STEPS"], removed: ["WRITE_STEPS"] });
  });
});
```

- [x] **Step 3: Run it to make sure it fails**

Run: `npm run test:scripts -- mobile-shell`
Expected: FAIL, `ENOENT` for `AndroidManifest.xml`.

- [x] **Step 4: Write the project files**

`mobile/package.json`:

```json
{
  "name": "ai-workout-mobile",
  "private": true,
  "scripts": {
    "sync": "cap sync android",
    "open": "cap open android"
  },
  "dependencies": {
    "@capacitor/android": "9.2.0",
    "@capacitor/core": "9.2.0",
    "@capgo/capacitor-health": "9.0.1"
  },
  "devDependencies": {
    "@capacitor/cli": "9.2.0"
  },
  "engines": {
    "node": ">=24"
  }
}
```

`mobile/capacitor.config.json`:

```json
{
  "appId": "app.path.fitness",
  "appName": "PATH",
  "webDir": "www",
  "loggingBehavior": "none",
  "server": {
    "url": "https://ai-workout-o7w6.onrender.com"
  }
}
```

`mobile/www/index.html` (never shown while `server.url` is set; Capacitor will not copy without it):

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>PATH</title>
  </head>
  <body>
    <p>PATH could not load.</p>
  </body>
</html>
```

`mobile/www/privacypolicy.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>PATH and your health data</title>
  </head>
  <body>
    <h1>PATH and your health data</h1>
    <p>
      PATH reads your steps, heart rate and sleep from Health Connect to show you the last 7 days on
      its Summary screen.
    </p>
    <p>
      The readings stay on this phone. They are not sent to a server, saved to your account or
      shared with anyone, and PATH writes nothing to Health Connect.
    </p>
    <p>You can remove the permission at any time in Health Connect's settings.</p>
  </body>
</html>
```

- [x] **Step 5: Install and generate the Android project**

Run, from `D:/ai-workout/mobile`:

```bash
npm install --before=2026-12-14
npx cap add android
npx cap sync android
```

Expected: `mobile/package-lock.json` and `mobile/android/` exist, and `sync` lists `@capgo/capacitor-health@9.0.1` among the plugins. The root `package-lock.json` is unchanged (`git status` confirms it).

- [x] **Step 6: Edit the manifest**

In `mobile/android/app/src/main/AndroidManifest.xml`, add `xmlns:tools="http://schemas.android.com/tools"` to the `<manifest>` tag, change `android:allowBackup="true"` to `android:allowBackup="false"`, and add this after the `INTERNET` permission:

```xml
    <!-- Health Connect: read three things. The plugin's manifest declares many
         more, and each is removed from the merged app. -->
    <uses-permission android:name="android.permission.health.READ_STEPS" />
    <uses-permission android:name="android.permission.health.READ_HEART_RATE" />
    <uses-permission android:name="android.permission.health.READ_SLEEP" />
    <uses-permission android:name="android.permission.health.WRITE_STEPS" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_DISTANCE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_DISTANCE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_ACTIVE_CALORIES_BURNED" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_ACTIVE_CALORIES_BURNED" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_HEART_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_WEIGHT" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_WEIGHT" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_SLEEP" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_RESPIRATORY_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_RESPIRATORY_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_OXYGEN_SATURATION" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_OXYGEN_SATURATION" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_RESTING_HEART_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_RESTING_HEART_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_HEART_RATE_VARIABILITY" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_HEART_RATE_VARIABILITY" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_VO2_MAX" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_VO2_MAX" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_BLOOD_PRESSURE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_BLOOD_PRESSURE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_BLOOD_GLUCOSE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_BLOOD_GLUCOSE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_BODY_TEMPERATURE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_BODY_TEMPERATURE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_HEIGHT" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_HEIGHT" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_FLOORS_CLIMBED" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_FLOORS_CLIMBED" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_BODY_FAT" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_BODY_FAT" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_BASAL_BODY_TEMPERATURE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_BASAL_BODY_TEMPERATURE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_BASAL_METABOLIC_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_BASAL_METABOLIC_RATE" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_TOTAL_CALORIES_BURNED" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_TOTAL_CALORIES_BURNED" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_MINDFULNESS" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_MINDFULNESS" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_HYDRATION" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_HYDRATION" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_NUTRITION" tools:node="remove" />
    <uses-permission android:name="android.permission.health.WRITE_NUTRITION" tools:node="remove" />
    <uses-permission android:name="android.permission.health.READ_EXERCISE" tools:node="remove" />
```

- [x] **Step 7: Keep the linters and the image out of `mobile/`**

- `eslint.config.js`: add `"mobile/**",` to the global `ignores` list, after `".githooks/**",`.
- `.prettierignore`: add `mobile/android` under the "Byte-sensitive or tool-owned files" block.
- `.dockerignore`: add `mobile` under "Not needed at runtime".

- [x] **Step 8: Run the checks**

```bash
git add -N mobile scripts/__tests__/mobile-shell.test.mjs
npm run test:scripts
npm run lint
npm run format:check
npm run knip
```

Expected: all pass, `mobile-shell` with 4 tests. `git status --short mobile` shows no `build/`, `.gradle/`, `local.properties` or `assets/public` files (the generated `.gitignore` covers them).

---

### Task 2: The spike, on the phone (gate)

**Needs from the owner:** Android Studio 2026.1.4 or later with SDK 37; the phone on USB with USB debugging on; on Android 13 or older, Health Connect installed.

- [ ] **Step 1: Build and install**

Run `npm run open` in `mobile/`, let Android Studio finish its Gradle sync, choose the phone and press Run.
Expected: the app opens and shows the live site. The first load can take a minute while the host wakes.

- [ ] **Step 2: Call the bridge, first load**

On the computer open `chrome://inspect/#devices`, press **inspect** under the app, and type:

```js
Boolean(navigator.serviceWorker.controller);
await window.Capacitor.Plugins.Health.isAvailable();
```

Expected: the second line returns `{ available: true, platform: "android" }`.

- [ ] **Step 3: Call it again under the service worker**

Close the app from the recent-apps list, open it, inspect again and run both lines.
Expected: `true`, then the same availability object.

- [ ] **Step 4: Check the permission sheet**

Sign in, then type:

```js
await window.Capacitor.Plugins.Health.requestAuthorization({
  read: ["steps", "heartRate", "sleep"]
});
```

Expected: Health Connect's sheet lists three read permissions and no write; its privacy policy link shows the bundled page; the result's `readAuthorized` names what was allowed. No reading appears in the console.

- [ ] **Step 5: Decide**

Record the phone's Android version, its WebView version and the four results in this plan. If `window.Capacitor` is missing or a call rejects, stop: use superpowers:systematic-debugging, and if no small change fixes it, put the spec's two choices to the owner (a bundled build with token sign-in, or dropping C3).

- [ ] **Step 6: Commit and open PR 1**

```bash
git add mobile scripts/__tests__/mobile-shell.test.mjs eslint.config.js .prettierignore .dockerignore docs
git update-index --chmod=+x mobile/android/gradlew
git commit -m "feat: add the Android shell that loads the live site"
```

---

### Task 3: Days and sums

**Files:**

- Create: `client/src/pages/dashboard/lib/healthDays.js`
- Test: `client/src/pages/dashboard/lib/__tests__/healthDays.test.js`

**Interfaces:**

- Consumes: `toLocalDateKey(date)` and `toNumberOrNull(value)` from `client/src/lib/units.js`.
- Produces:
  - `lastDays(now: Date, count: number): { key: string, start: Date }[]`, oldest first
  - `valuesByDay(samples): Record<string, number>`
  - `sleepMinutesByDay(samples): Record<string, number>`

- [x] **Step 1: Branch and add the dependencies**

```bash
git checkout main && git pull
git checkout -b feat/health-card
npm install -w client --save-exact --before=2026-12-14 @capacitor/core@9.2.0 @capgo/capacitor-health@9.0.1
```

- [x] **Step 2: Write the failing test**

```js
import { describe, expect, test } from "vitest";
import { lastDays, sleepMinutesByDay, valuesByDay } from "../healthDays";

/** @param {number} day @param {number} hour @param {number} [minute] */
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
/** @param {string} startDate @param {string} endDate @param {unknown} [value] */
const span = (startDate, endDate, value) => ({ startDate, endDate, value });

describe("lastDays", () => {
  test("gives each day's local midnight, oldest first, ending today", () => {
    const days = lastDays(new Date(2026, 11, 27, 15, 30), 3);
    expect(days.map((day) => day.key)).toEqual(["2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(days[0].start).toEqual(new Date(2026, 11, 25));
  });
});

describe("valuesByDay", () => {
  test("keys a day's bucket by its middle, so a clock change keeps the day", () => {
    expect(valuesByDay([span(at(25, 23), at(26, 23), 4000)])).toEqual({ "2026-12-26": 4000 });
  });

  test("keeps a measured zero and drops a missing value", () => {
    /** @param {unknown} value */
    const day = (value) => [span(at(26, 0), at(27, 0), value)];
    expect(valuesByDay(day(0))).toEqual({ "2026-12-26": 0 });
    for (const absent of [null, undefined, "", " ", "none"]) {
      expect(valuesByDay(day(absent))).toEqual({});
    }
  });
});

describe("sleepMinutesByDay", () => {
  test("gives a night to the day it ends", () => {
    expect(sleepMinutesByDay([span(at(25, 23), at(26, 7))])).toEqual({ "2026-12-26": 480 });
  });

  test("counts overlapping sessions once, in any order", () => {
    const samples = [
      span(at(26, 1), at(26, 7)),
      span(at(25, 23), at(26, 6)),
      span(at(26, 2), at(26, 3))
    ];
    expect(sleepMinutesByDay(samples)).toEqual({ "2026-12-26": 480 });
  });

  test("adds a nap to the same day's night", () => {
    const samples = [span(at(25, 23), at(26, 6)), span(at(26, 14), at(26, 14, 30))];
    expect(sleepMinutesByDay(samples)).toEqual({ "2026-12-26": 450 });
  });

  test("ignores a session with no usable times", () => {
    const samples = [span("", at(26, 6)), span(at(26, 6), at(26, 6))];
    expect(sleepMinutesByDay(samples)).toEqual({});
  });
});
```

- [x] **Step 3: Run it to make sure it fails**

Run: `npm run test -w client -- healthDays`
Expected: FAIL, cannot resolve `../healthDays`.

- [x] **Step 4: Write the module**

```js
/**
 * The health card's date arithmetic: the days it lists, and Health Connect's
 * buckets and sleep sessions as one number per local day.
 */
import { toLocalDateKey, toNumberOrNull } from "../../../lib/units";

/** @typedef {{ startDate: string, endDate: string, value?: unknown }} HealthSpan */

/**
 * The last `count` local days ending on `now`'s, oldest first, each with its
 * midnight.
 * @param {Date} now
 * @param {number} count
 */
export const lastDays = (now, count) =>
  Array.from({ length: count }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1 - index));
    return { key: toLocalDateKey(start), start };
  });

/**
 * Day buckets as { day key: value }. A bucket is 24 hours from a midnight, so
 * its middle names its day across a clock change. A missing value has no entry.
 * @param {HealthSpan[]} samples
 */
export const valuesByDay = (samples) => {
  /** @type {Record<string, number>} */
  const days = {};
  for (const sample of samples) {
    const value = toNumberOrNull(sample.value);
    if (value === null) continue;
    const middle = (Date.parse(sample.startDate) + Date.parse(sample.endDate)) / 2;
    days[toLocalDateKey(new Date(middle))] = value;
  }
  return days;
};

/**
 * Minutes asleep per day, overlapping sessions counted once, a session going to
 * the day it ends.
 * @param {HealthSpan[]} samples
 */
export const sleepMinutesByDay = (samples) => {
  const spans = samples
    .map((sample) => [Date.parse(sample.startDate), Date.parse(sample.endDate)])
    // NaN fails the comparison, so an unreadable time drops out here too.
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  /** @type {number[][]} */
  const merged = [];
  for (const [start, end] of spans) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  /** @type {Record<string, number>} */
  const days = {};
  for (const [start, end] of merged) {
    const key = toLocalDateKey(new Date(end));
    days[key] = (days[key] ?? 0) + Math.round((end - start) / 60000);
  }
  return days;
};
```

- [x] **Step 5: Run it to make sure it passes**

Run: `npm run test -w client -- healthDays`
Expected: PASS, 7 tests.

- [ ] **Step 6: Commit**

```bash
git add client/src/pages/dashboard/lib client/package.json package-lock.json
git commit -m "feat: add the health card's day arithmetic"
```

---

### Task 4: The card

**Files:**

- Create: `client/src/pages/dashboard/hooks/useHealthConnect.js`, `client/src/pages/dashboard/components/HealthCard.jsx`, `client/src/pages/dashboard/components/HealthCard.css`
- Test: `client/src/pages/dashboard/components/__tests__/HealthCard.test.jsx`

**Interfaces:**

- Consumes: Task 3's three functions; `Health` from `@capgo/capacitor-health`.
- Produces: `HealthCard` (default export, no props). `useHealthConnect()` returns `{ view, connect, disconnect, retry, openSettings }`.

- [x] **Step 1: Write the failing test**

```jsx
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import HealthCard from "../HealthCard";

const health = vi.hoisted(() => ({
  isAvailable: vi.fn(),
  checkAuthorization: vi.fn(),
  requestAuthorization: vi.fn(),
  queryAggregated: vi.fn(),
  readSamples: vi.fn(),
  openHealthConnectSettings: vi.fn()
}));
vi.mock("@capgo/capacitor-health", () => ({ Health: health }));

const ALL = ["steps", "heartRate", "sleep"];
/** @param {number} day @param {number} hour */
const at = (day, hour) => new Date(2026, 11, day, hour).toISOString();
/** @param {number} value */
const bucket = (value) => ({ startDate: at(27, 0), endDate: at(28, 0), value });
/** @param {string[]} types */
const granted = (types) => ({ readAuthorized: types, readDenied: [] });
const todayCells = () =>
  [...screen.getAllByRole("row")[1].querySelectorAll("th, td")].map((cell) => cell.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 27, 12));
  window.localStorage.clear();
  health.isAvailable.mockResolvedValue({ available: true });
  health.checkAuthorization.mockResolvedValue(granted(ALL));
  health.requestAuthorization.mockResolvedValue(granted(ALL));
  health.queryAggregated.mockImplementation(async ({ dataType }) => ({
    samples: [bucket(dataType === "steps" ? 8123 : 61.6)]
  }));
  health.readSamples.mockResolvedValue({
    samples: [{ startDate: at(26, 23), endDate: at(27, 6) }]
  });
  health.openHealthConnectSettings.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("HealthCard", () => {
  test("shows seven days, newest first, with a dash where there is no reading", async () => {
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(screen.getAllByRole("row")).toHaveLength(8);
    expect(todayCells()).toEqual(["2026-12-27", "8,123", "62 bpm", "7 h 0 min"]);
    const yesterday = screen.getAllByRole("row")[2];
    expect(yesterday.textContent).toBe("2026-12-26------");
  });

  test("shows a measured zero as zero", async () => {
    health.queryAggregated.mockResolvedValue({ samples: [bucket(0)] });
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(todayCells().slice(1, 3)).toEqual(["0", "0 bpm"]);
  });

  test("lists only what was allowed, and reads only that", async () => {
    health.checkAuthorization.mockResolvedValue(granted(["steps"]));
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Day",
      "Steps"
    ]);
    expect(health.readSamples).not.toHaveBeenCalled();
    expect(health.queryAggregated).toHaveBeenCalledTimes(1);
  });

  test("says when Health Connect is missing", async () => {
    health.isAvailable.mockResolvedValue({ available: false });
    render(<HealthCard />);
    await screen.findByText("Health Connect is not available on this phone.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("connects, then offers settings when permission is refused", async () => {
    health.checkAuthorization.mockResolvedValue(granted([]));
    health.requestAuthorization.mockResolvedValue(granted([]));
    render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open Health Connect settings" }));
    expect(health.requestAuthorization).toHaveBeenCalledWith({ read: ALL });
    expect(health.openHealthConnectSettings).toHaveBeenCalled();
  });

  test("stays refused when the app comes back to the front", async () => {
    health.checkAuthorization.mockResolvedValue(granted([]));
    health.requestAuthorization.mockResolvedValue(granted([]));
    render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
    await screen.findByRole("button", { name: "Open Health Connect settings" });
    fireEvent(document, new Event("visibilitychange"));
    await vi.waitFor(() => expect(health.checkAuthorization).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Open Health Connect settings" })).toBeTruthy();
  });

  test("disconnects, remembers it, and reconnects", async () => {
    health.openHealthConnectSettings.mockRejectedValue(new Error("no settings screen"));
    const first = render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    expect(screen.queryByRole("table")).toBeNull();
    expect(health.openHealthConnectSettings).toHaveBeenCalled();
    first.unmount();

    health.queryAggregated.mockClear();
    render(<HealthCard />);
    const connect = await screen.findByRole("button", { name: "Connect" });
    expect(health.queryAggregated).not.toHaveBeenCalled();
    fireEvent.click(connect);
    await screen.findByRole("table");
  });

  test("still disconnects when the phone's storage refuses", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    const reading = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect" }));
    fireEvent(document, new Event("visibilitychange"));
    await vi.waitFor(() => expect(health.isAvailable).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("table")).toBeNull();
    storage.mockRestore();
    reading.mockRestore();
  });

  test("names a reading that failed and reads again", async () => {
    health.readSamples.mockRejectedValueOnce(new Error("rate limited"));
    render(<HealthCard />);
    await screen.findByText("Could not read sleep.");
    expect(todayCells()).toEqual(["2026-12-27", "8,123", "62 bpm", "--"]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("7 h 0 min");
  });

  test("offers another try when Health Connect cannot be reached", async () => {
    health.checkAuthorization.mockRejectedValueOnce(new Error("binder died"));
    render(<HealthCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("table");
  });

  test("is left out of Sentry's replay", async () => {
    const { container } = render(<HealthCard />);
    await screen.findByRole("table");
    expect(container.firstElementChild?.hasAttribute("data-sentry-block")).toBe(true);
  });

  test("puts no reading in browser storage", async () => {
    render(<HealthCard />);
    await screen.findByRole("table");
    expect(window.localStorage.length).toBe(0);
  });
});
```

- [x] **Step 2: Run it to make sure it fails**

Run: `npm run test -w client -- HealthCard`
Expected: FAIL, cannot resolve `../HealthCard`.

- [x] **Step 3: Write the hook**

```js
/**
 * The health card's state: asks Health Connect what it may read, and reads the
 * last 7 days. Readings are held in state only, never stored or sent.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Health } from "@capgo/capacitor-health";
import { lastDays, sleepMinutesByDay, valuesByDay } from "../lib/healthDays";

/** @typedef {"steps" | "heartRate" | "sleep"} HealthType */
/** @typedef {Partial<Record<HealthType, Record<string, number>>>} Readings */
/**
 * @typedef {{ status: "loading" | "unavailable" | "disconnected" | "refused" | "error" }
 *   | { status: "connected", days: string[], granted: HealthType[], readings: Readings,
 *       failed: HealthType[] }} HealthView
 */

/** @type {HealthType[]} */
const TYPES = ["steps", "heartRate", "sleep"];
const DISCONNECTED_KEY = "healthDisconnected";
const DAY_MS = 24 * 60 * 60 * 1000;

const storedDisconnect = () => {
  try {
    return window.localStorage.getItem(DISCONNECTED_KEY) === "1";
  } catch {
    return false;
  }
};

/** @param {boolean} off */
const storeDisconnect = (off) => {
  try {
    if (off) window.localStorage.setItem(DISCONNECTED_KEY, "1");
    else window.localStorage.removeItem(DISCONNECTED_KEY);
  } catch {
    // The choice then lasts only as long as the page.
  }
};

/** @param {HealthType[]} granted */
const readWeek = async (granted) => {
  const now = new Date();
  const days = lastDays(now, 7);
  const first = days[0].start;
  const range = { startDate: first.toISOString(), endDate: now.toISOString() };
  /**
   * @param {"steps" | "heartRate"} dataType
   * @param {"sum" | "average"} aggregation
   */
  const daily = async (dataType, aggregation) => {
    const result = await Health.queryAggregated({
      ...range,
      dataType,
      bucket: "day",
      aggregation
    });
    return valuesByDay(result.samples);
  };
  const read = {
    steps: () => daily("steps", "sum"),
    heartRate: () => daily("heartRate", "average"),
    sleep: async () => {
      const result = await Health.readSamples({
        dataType: "sleep",
        // A night that ends on the first day may have started the evening before.
        startDate: new Date(first.getTime() - DAY_MS).toISOString(),
        endDate: range.endDate,
        limit: 500,
        ascending: true
      });
      return sleepMinutesByDay(result.samples);
    }
  };
  const results = await Promise.allSettled(granted.map((type) => read[type]()));
  /** @type {Readings} */
  const readings = {};
  /** @type {HealthType[]} */
  const failed = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") readings[granted[index]] = result.value;
    else failed.push(granted[index]);
  });
  return { days: days.map((day) => day.key).reverse(), readings, failed };
};

/**
 * What the health card shows and what its buttons do. It reads again whenever
 * the app returns to the front, so a change made in settings shows.
 */
export default function useHealthConnect() {
  const [view, setView] = useState(/** @type {HealthView} */ ({ status: "loading" }));
  // Only the newest read may set the view.
  const latest = useRef(0);
  const off = useRef(storedDisconnect());
  const refused = useRef(false);
  const asking = useRef(false);

  const load = useCallback(async (/** @type {boolean} */ ask) => {
    const run = (latest.current += 1);
    /** @param {HealthView} next */
    const show = (next) => {
      if (run === latest.current) setView(next);
    };
    try {
      const { available } = await Health.isAvailable();
      if (!available) return show({ status: "unavailable" });
      if (off.current) return show({ status: "disconnected" });
      const auth = ask
        ? await Health.requestAuthorization({ read: TYPES })
        : await Health.checkAuthorization({ read: TYPES });
      const granted = TYPES.filter((type) => auth.readAuthorized.includes(type));
      if (ask) refused.current = granted.length === 0;
      if (!granted.length) return show({ status: refused.current ? "refused" : "disconnected" });
      refused.current = false;
      show({ status: "connected", granted, ...(await readWeek(granted)) });
    } catch {
      show({ status: "error" });
    }
  }, []);

  // Reads on mount and on each return to the front. The permission sheet also
  // hides the page, so its own answer is not overtaken.
  useEffect(() => {
    load(false);
    const onVisible = () => {
      if (document.visibilityState === "visible" && !asking.current) load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      latest.current += 1;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const openSettings = () => {
    Health.openHealthConnectSettings().catch(() => {});
  };

  const connect = async () => {
    off.current = false;
    storeDisconnect(false);
    asking.current = true;
    await load(true);
    asking.current = false;
  };

  const disconnect = () => {
    off.current = true;
    storeDisconnect(true);
    latest.current += 1;
    setView({ status: "disconnected" });
    openSettings();
  };

  return { view, connect, disconnect, retry: () => load(false), openSettings };
}
```

- [x] **Step 4: Write the card and its stylesheet**

`HealthCard.jsx`:

```jsx
/**
 * The Android app's card in Summary: the last 7 days of steps, heart rate and
 * sleep from Health Connect. HealthSection loads it only inside the app.
 */
import useHealthConnect from "../hooks/useHealthConnect";
import "./HealthCard.css";

/** @typedef {import("../hooks/useHealthConnect.js").HealthType} HealthType */

/** @type {Record<HealthType, { title: string, word: string, format: (value: number) => string }>} */
const COLUMNS = {
  steps: { title: "Steps", word: "steps", format: (value) => value.toLocaleString("en-US") },
  heartRate: {
    title: "Heart rate",
    word: "heart rate",
    format: (value) => `${Math.round(value)} bpm`
  },
  sleep: {
    title: "Sleep",
    word: "sleep",
    format: (minutes) => `${Math.floor(minutes / 60)} h ${minutes % 60} min`
  }
};

/**
 * The card. It holds its own state and takes no props. Sentry's replay skips it.
 */
export default function HealthCard() {
  const { view, connect, disconnect, retry, openSettings } = useHealthConnect();
  return (
    <section className="panel summary-card health-card" data-sentry-block="">
      <h2>Health Connect</h2>
      {view.status === "loading" ? <p className="muted">Checking Health Connect...</p> : null}
      {view.status === "unavailable" ? (
        <p className="muted">Health Connect is not available on this phone.</p>
      ) : null}
      {view.status === "disconnected" || view.status === "refused" ? (
        <>
          <p className="muted">
            Shows your steps, heart rate and sleep for the last 7 days. The readings stay on this
            phone.
          </p>
          <button type="button" className="ghost" onClick={connect}>
            Connect
          </button>
          {view.status === "refused" ? (
            <button type="button" className="ghost" onClick={openSettings}>
              Open Health Connect settings
            </button>
          ) : null}
        </>
      ) : null}
      {view.status === "error" ? (
        <>
          <p className="muted">Could not read Health Connect.</p>
          <button type="button" className="ghost" onClick={retry}>
            Try again
          </button>
        </>
      ) : null}
      {view.status === "connected" ? (
        <>
          <table className="health-table">
            <thead>
              <tr>
                <th scope="col">Day</th>
                {view.granted.map((type) => (
                  <th key={type} scope="col">
                    {COLUMNS[type].title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.days.map((day) => (
                <tr key={day}>
                  <th scope="row">{day}</th>
                  {view.granted.map((type) => {
                    const value = view.readings[type]?.[day];
                    return (
                      <td key={type}>{value === undefined ? "--" : COLUMNS[type].format(value)}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {view.failed.length ? (
            <>
              {view.failed.map((type) => (
                <p key={type} className="muted">
                  Could not read {COLUMNS[type].word}.
                </p>
              ))}
              <button type="button" className="ghost" onClick={retry}>
                Try again
              </button>
            </>
          ) : null}
          <button type="button" className="ghost" onClick={disconnect}>
            Disconnect
          </button>
        </>
      ) : null}
    </section>
  );
}
```

`HealthCard.css`:

```css
/* HealthCard, the Android app's readings table in Summary. Imported by the card;
   the panel and card layout come from SummaryView.css and theme.css. */

.health-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.health-table th,
.health-table td {
  padding: 6px 4px;
  text-align: left;
}
```

- [x] **Step 5: Run it to make sure it passes**

Run: `npm run test -w client -- HealthCard`
Expected: PASS, 12 tests.

- [ ] **Step 6: Commit**

```bash
git add client/src/pages/dashboard
git commit -m "feat: add the Health Connect card"
```

---

### Task 5: Put it in Summary, inside the app only

**Files:**

- Create: `client/src/pages/dashboard/components/HealthSection.jsx`
- Test: `client/src/pages/dashboard/components/__tests__/HealthSection.test.jsx`
- Modify: `client/src/pages/dashboard/views/SummaryView.jsx`, `client/vite.config.js`, `scripts/__tests__/mobile-shell.test.mjs`, `.github/dependabot.yml`, `README.md`, `CLAUDE.md`

**Interfaces:**

- Consumes: `HealthCard` (Task 4).
- Produces: `HealthSection` (default export, no props).

- [x] **Step 1: Write the failing test**

```jsx
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

/** @param {() => { default: () => import("react").ReactNode }} factory */
const load = async (factory) => {
  vi.resetModules();
  vi.doMock("../HealthCard", factory);
  return (await import("../HealthSection")).default;
};
const card = () => ({ default: () => <p>the card</p> });
const shell = /** @type {{ Capacitor?: { isNativePlatform: () => boolean } }} */ (
  /** @type {unknown} */ (window)
);
/** @param {boolean} native */
const inApp = (native) => {
  shell.Capacitor = { isNativePlatform: () => native };
};

afterEach(() => {
  delete shell.Capacitor;
});

describe("HealthSection", () => {
  test("renders nothing in a browser", async () => {
    const HealthSection = await load(card);
    expect(render(<HealthSection />).container.innerHTML).toBe("");
    inApp(false);
    expect(render(<HealthSection />).container.innerHTML).toBe("");
  });

  test("loads the card inside the app", async () => {
    inApp(true);
    const HealthSection = await load(card);
    render(<HealthSection />);
    expect(await screen.findByText("the card")).toBeTruthy();
  });

  test("says so when the card cannot be fetched", async () => {
    inApp(true);
    const HealthSection = await load(() => {
      throw new Error("offline");
    });
    render(<HealthSection />);
    expect(await screen.findByText("Could not load the health card.")).toBeTruthy();
  });
});
```

- [x] **Step 2: Run it to make sure it fails**

Run: `npm run test -w client -- HealthSection`
Expected: FAIL, cannot resolve `../HealthSection`.

- [x] **Step 3: Write the component**

```jsx
/**
 * Renders the health card inside the Android app and nothing in a browser. The
 * card and the health plugin are a chunk of their own, fetched only in the app.
 */
import { Suspense, lazy } from "react";

const HealthCard = lazy(() =>
  // Offline the chunk cannot be fetched, which must not take the dashboard down.
  import("./HealthCard").catch(() => ({
    default: () => <p className="muted">Could not load the health card.</p>
  }))
);

/** Whether the page is running in the app: the native shell injects the flag. */
const isNativeShell = () =>
  Boolean(
    /** @type {{ Capacitor?: { isNativePlatform?: () => boolean } }} */ (
      /** @type {unknown} */ (window)
    ).Capacitor?.isNativePlatform?.()
  );

/** The Summary view's slot for the card. */
export default function HealthSection() {
  if (!isNativeShell()) return null;
  return (
    <Suspense fallback={null}>
      <HealthCard />
    </Suspense>
  );
}
```

- [x] **Step 4: Run it to make sure it passes**

Run: `npm run test -w client -- HealthSection`
Expected: PASS, 3 tests.

- [x] **Step 5: Add it to Summary**

In `SummaryView.jsx`, add `import HealthSection from "../components/HealthSection";` after the `lib/units` import, and between the Weekly progress section's closing `</section>` and the `{/* ---- Recent workouts ---- */}` comment add:

```text
        {/* ---- Health Connect, in the Android app only ---- */}
        <HealthSection />
```

- [x] **Step 6: Keep the chunks out of the precache**

In `client/vite.config.js`, add to `workbox.globIgnores`:

```js
// The Android app's health card and the plugin's web stand-in, which
// a browser never asks for.
("**/HealthCard-*", "**/web-*.js");
```

Run `npm run build`, then check `client/dist/assets` and `client/dist/sw.js`.
Expected: one `HealthCard-*.js`, one `HealthCard-*.css` and one `web-*.js`; `sw.js` names none of them; the main `index-*.js` grows by under 1 kB; no chunk-size warning. If a second `web-*.js` exists, ignore the plugin's one by a narrower pattern.

- [x] **Step 7: Guard the plugin's permissions and versions**

Append to `scripts/__tests__/mobile-shell.test.mjs`, inside the `describe`:

```js
test("removes every other permission the installed plugin declares", () => {
  const declared = healthPermissions(
    read("node_modules/@capgo/capacitor-health/android/src/main/AndroidManifest.xml")
  ).kept;
  const { removed } = healthPermissions(manifest);
  expect(declared.length).toBeGreaterThan(ALLOWED.length);
  expect(declared.filter((name) => !ALLOWED.includes(name) && !removed.includes(name))).toEqual([]);
});

test("the site and the shell use the same bridge and plugin versions", () => {
  const client = JSON.parse(read("client/package.json")).dependencies;
  const mobile = JSON.parse(read("mobile/package.json")).dependencies;
  for (const name of ["@capacitor/core", "@capgo/capacitor-health"]) {
    expect(client[name]).toBe(mobile[name]);
  }
});
```

In `.github/dependabot.yml`, add to the root npm entry's `ignore` list:

```yaml
# The Android shell in mobile/ pins the same versions, and Dependabot does
# not read it: bump both by hand.
- dependency-name: "@capacitor/*"
- dependency-name: "@capgo/*"
```

- [x] **Step 8: Document it**

In `README.md`, add an "Android app" section: what it shows, that it needs Node 24 and Android Studio 2026.1.4 with SDK 37, and `cd mobile && npm ci && npm run sync && npm run open`. In `CLAUDE.md`, under File Organization, add:

```markdown
- `mobile/` — the Android app, a Capacitor shell that loads the live site. Its own lockfile,
  not a workspace; its versions match the client's, and `mobile-shell.test.mjs` checks that
```

- [x] **Step 9: Run every gate**

```bash
npm run postgres:local:start -w server
npm run test:coverage
npm run lint
npm run typecheck
npm run knip
npm run format:check
npm run build
npm run test:scripts
REDIS_URL= REDIS_HOST= npm run test:e2e
```

Expected: all pass, coverage above the floors. (If the Postgres helper does not return, check port 55432 is listening and go on.) If `knip` reports `@capacitor/core` as unused, it is the plugin's peer dependency: add it to `ignoreDependencies` for the `client` workspace in `knip.jsonc`, with that reason in a comment.

- [ ] **Step 10: Commit, open PR 2, and check on the phone**

```bash
git add client scripts .github/dependabot.yml README.md CLAUDE.md package-lock.json knip.jsonc docs
git commit -m "feat: show Health Connect readings in the Android app"
```

After the owner merges and Deploy succeeds, open the app and check: the card connects; the sheet lists three reads; the numbers match Health Connect's own screens for two days; refusing shows the settings button; Disconnect hides the table and stays after a restart; Reload appears if the old build is cached; a desktop browser shows no card and fetches no `HealthCard` file.
