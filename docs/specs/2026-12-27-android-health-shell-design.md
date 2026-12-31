# Android app that reads health data (roadmap C3) design

Status: **applied** 2026-12-29, in #605 (`40221fb`) and #609 (`79ade5c`).

## Goal

On the owner's Android phone, an installed app shows the live site and, in Logs' Summary, the
last 7 days of steps, heart rate and sleep from Health Connect.

C3 was written as iOS and Android shells that bundle the React build and go out through
TestFlight and Play. The owner chose on 2026-12-27: Android only, no store accounts or fees,
and a shell that loads the deployed site, so that cookie sign-in is unchanged (gate G6). Apple
Health waits for a Mac.

## First step: a spike that can fail

Three things are unproven, and the rest is not built until they work on the phone:

1. Capacitor's native bridge reaches a page loaded from `server.url`. Capacitor documents that
   setting as meant for development, not production.
2. It still does with this app's service worker in control of the page, on a first load and on
   a second one.
3. The site's Content-Security-Policy does not block it.

The spike is the shell plus one `Health.isAvailable()` call, typed into Chrome's remote
inspector. If it fails and no small change fixes it, work stops and the owner chooses again
(a bundled build with token sign-in, or dropping C3).

## The shell

A new `mobile/` folder holds the Capacitor project, with its own `package.json` and lockfile.
It is not an npm workspace: `@capacitor/cli` needs Node 24, and CI and the container build
should not install it.

- `server.url` is the live site's origin. There is no `allowNavigation`, so no other origin
  gets the bridge.
- The app bundles a privacy page, which Health Connect's "Privacy policy" link opens, and an
  `index.html` that Capacitor will not copy without and that is never shown.
- Capacitor's logging is off, because it writes plugin results to the console, which Sentry
  records. The app is left out of device backups, which would copy the signed-in session.
- The permissions are `READ_STEPS`, `READ_HEART_RATE` and `READ_SLEEP`. The plugin's manifest
  also declares many others, writes among them, and each is removed in the app's manifest.
- The app also asks for approximate location, which the site's weather and air quality
  cards need. Android asks the user when the site does. Precise and background location are
  not declared, and on Android 11 and older the cards get no location in the app.
- Delivery is a debug build installed over USB. No signing key and no store.

The plugin is `@capgo/capacitor-health` (MPL-2.0, published on public npm), with Capacitor 9.

## What the site shows

A card in Summary, only inside the shell (`window.Capacitor.isNativePlatform()`). In a
browser nothing changes, and the plugin's code is a lazy chunk that is never fetched, so the
service worker does not precache it. Offline, the card says it could not load.

The table has a row per day and a column per reading.

| State                     | The card shows                                                  |
| ------------------------- | --------------------------------------------------------------- |
| Health Connect is missing | One line saying so                                              |
| First time on the phone   | Health Connect's permission screen opens by itself              |
| Not allowed               | What is read, that it stays on the phone, Connect, and settings |
| Connected                 | 7 days: steps, average heart rate, sleep, and a refresh button  |
| A read failed             | That reading failed, and the refresh button                     |

The permission screen opens by itself once per phone, because Android stops an app asking after
two refusals. There is no Disconnect: permission is removed in Health Connect's settings.

- A day with no reading shows a dash, never 0. The values go through `toNumberOrNull`.
- Steps and heart rate use `queryAggregated`, which lets Health Connect merge sources. Sleep
  has no aggregate, so it is summed from sessions, overlaps counted once, and a night belongs
  to the day it ends.
- Some permissions granted and others refused shows the granted columns.

## Where the data goes

Nowhere. It is read from the phone each time the card is shown and held in memory. It is not
sent to the server, not saved to the account, not put in the offline outbox or browser
storage, and not logged. Sentry's replay runs on this page, so the card is excluded from it
with `data-sentry-block`.

## Needs from the owner

- Android Studio 2026.1.4 or later with SDK 37. The installed one is an older build and its
  bundled Java is missing.
- A phone on Android 8 or later with USB debugging on. Before Android 14, Health Connect is a
  separate install.
- Another app that writes to Health Connect (a watch's app, Samsung Health, Google Fit), or
  there is nothing to read.

## Tests

- Client unit tests for the card's states and for the sleep and day arithmetic, with the
  plugin stubbed. Coverage floors hold.
- A repository test that the shell asks for those three permissions and no other.
- The browser E2E suite is unchanged and must stay green.
- The bridge, the permission screens and real readings are checked by hand on the phone. No
  CI job builds the Android app.

## Not included

iOS, Apple Health, store release, writing to Health Connect, saving readings to the account,
background reads, and any use of the readings in plans or the readiness estimate.
