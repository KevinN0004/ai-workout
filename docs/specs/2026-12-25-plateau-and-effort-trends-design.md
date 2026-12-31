# Plateau and effort trends (roadmap D3) design

Status: **applied** 2026-12-26, in #601 (`1761cc9`) and #602 (`8cb59d0`).

## Goal

Logs' Progress panel names the lifts that have stopped improving and the lifts that feel
harder at the same weight, from the sets already logged.

D3 was written as a scheduled Python job that reads set data and writes trend rows for the
API to serve. The owner chose on 2026-12-25 to write the trends in JavaScript instead. The
browser already holds the workouts and already does the panel's arithmetic
(`client/src/pages/dashboard/lib/progress.js`), so there is no server change, table,
scheduled job or secret.

## Which lifts are looked at

A lift is its name ignoring case and surrounding space, as the records count it. It is
looked at only when its last session is within 14 days of today. A session with no date is
ignored, and an imported workout has no sets.

## Stalled lift

A session counts here only when the lift has a set with at least one rep in it, so a hold or
a failed set cannot make a lift look stalled. With `L` the date of the lift's last such
session:

- **recent** is its sessions after `L - 14 days`;
- **earlier** is its sessions from `L - 42 days` to `L - 14 days`, both ends included.

The lift is stalled when recent holds at least two sessions, earlier at least one, and no
recent set beats the best of the earlier ones. "Beats" is what the PR tag means: a higher
e1RM or a heavier set (more load, or the same load for more reps), and for a bodyweight
lift more reps. A lift is bodyweight when none of its sessions carries a load above 0. A
loaded lift whose earlier sessions carry no load has nothing to compare, so it is not
stalled.

Only the last six weeks are compared, so a best from before a long break does not mark every
lift on the way back. A lift with sets of more than 10 reps only has no e1RM and is judged
by its heaviest set.

This replaces the rule the owner was first shown, "the last three sessions span two weeks".
A lift trained twice a week fits three sessions into one week, so that rule would almost
never have fired.

## Effort rising

The rule is the server's, from `services/planning/progression.js`, which already lightens a
plan's lift on it:

- only sets with a load above 0 count, and only sessions in the 28 days before the Monday of
  this week, or in this week;
- a session's working load is its heaviest, and its effort the average RPE of the sets at
  that load;
- the lift's last three sessions used one working load, each averaged a higher RPE than the
  one before, and the last is above 8.

A session with no RPE breaks the run: it never counts as easy and never raises a flag.

The plan reads only the weeks before this one, so the panel can show a flag some days before
the plan lightens the lift. A contract test runs both rules on the same sessions.

## What the panel shows

A "Worth a look" block between this week's sets and the records, absent when nothing is
flagged. One line a lift and flag, most recently trained first:

- `Bench press: no new best in the last 2 weeks`
- `Squat: felt harder at 100 kg three sessions running`

Loads are in the region's unit, as the records are. When two or more lifts are flagged, one
line follows: "If this goes on, take an easier week." A lift with both flags counts once.
The block only informs: no plan, load or saved row changes.

## Code

- `client/src/pages/dashboard/lib/trends.js`: the two rules, over the sessions and today's
  date. It takes its set arithmetic from `progress.js`, which exports what it needs, rather
  than repeating it. Numbers are read through `toNumberOrNull`.
- `client/src/pages/dashboard/components/ProgressPanel.jsx`: the block.

## Tests

- `lib/__tests__/trends.test.js`: each rule at its edges (14 and 42 days, two recent
  sessions, one earlier), a bodyweight lift, sets above 10 reps, a missing RPE, a missing
  load against a 0 kg load, and a lift not trained lately.
- `lib/__tests__/`: the contract test against the server's `buildProgression`.
- `components/__tests__/ProgressPanel.test.jsx`: the block, its absence, the units and the
  easier-week line.

## Limits

- After a deload the loads are lower for a while, so a lift can read as stalled until it
  passes its old best.
- A gain only in the later sets of a session, such as 8, 8, 8 after 8, 7, 6 at one load,
  does not count, as it sets no record.

## Not included

A single readiness score (Summary already shows a recovery readiness estimate), trends by
muscle group or across the whole week, and any change to a plan.

## Records

The roadmap page's D3 entry is updated to say what was built.
