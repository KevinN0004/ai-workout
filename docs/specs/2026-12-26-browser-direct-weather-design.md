# The browser asks Open-Meteo for the weather, design

Status: **applied** 2026-12-27, in #603 (`e944dd9`) and #604 (`7303a0a`).

## Goal

The dashboard's weather card works on the live site again.

On 2026-12-25 and 2026-12-26 the live weather route answered 429 "Daily API request limit
exceeded. Please try again tomorrow." That message is Open-Meteo refusing the server. The
same kind of request from a development machine answered 200. The likely cause is that
Open-Meteo counts its free limit per IP address and Render's free tier shares its outgoing
addresses between services. This is inferred: who used the limit up cannot be seen from
outside Render.

The owner chose on 2026-12-26 to have the browser call Open-Meteo itself, so each visitor
uses their own limit and no key or account is needed.

## What this changes for the visitor

Open-Meteo now receives the visitor's IP address together with their position, rounded to
two decimals (about 1.1 km) as it is today. Until now it saw only the server's address. The
weather card says so, and credits Open-Meteo, whose data licence (CC BY 4.0) asks for it:

> Weather data by [Open-Meteo](https://open-meteo.com/). Your approximate location is sent
> to it.

Air quality is unchanged: OpenAQ needs a key, so that request stays on the server.

## The client module

`client/src/lib/weather.js`, called by `useDashboardData`:

```text
fetchWeatherRecommendation({ latitude, longitude }) -> Promise<WeatherRecommendation>
```

`WeatherRecommendation` is what the card, Tips and the cache already read: `location`,
`current`, `recommendation` and `daily`, with the same field names. `cache`, `fallback`,
`service` and `error` are gone, as nothing in the client reads them.

- It requests `https://api.open-meteo.com/v1/forecast` with the same `current` and `daily`
  fields and `timezone=auto` as the server route does now.
- It uses `fetch` with its own 12-second timeout and `credentials: "omit"`. It must not use
  `fetchWithTimeout`: that one marks the app's own server answered or unanswered, so an
  Open-Meteo outage would show the app as offline.
- The thresholds, reasons, summary and weather-code texts move over from
  `externalDataService.js` unchanged.
- Every reading goes through `toNumberOrNull` from `lib/units.js`. The weather code and
  `is_day` are guarded against absent input before `Number()`, as the server does.

## Failures

A refused, timed-out or unreadable answer throws `Unable to load weather recommendation.`
Open-Meteo's own wording is never shown, so a visitor is not told they hit a limit. The
loader's existing handling applies: the last reading stays, with "Unable to refresh
weather. Showing the last update.", and the refresh button tries again. There is no
automatic retry.

One behaviour changes. An answer with none of temperature, wind, precipitation and weather
code is treated as a failure. Today it reads as "Outdoor session is recommended today" and
"Weather looks suitable for outdoor training", which is advice drawn from no readings.

An outage today also sets Tips' weather mode to indoor, through the server's fallback
answer. Without a reading, Tips will have no weather mode.

## Security policy

`connect-src` in `server/src/index.js` gains `https://api.open-meteo.com`, that one origin.

The request carries coordinates in its query string. `errorTracking.js` already turns
query-string collection off for Sentry; the plan checks that this holds for a request to
another origin in breadcrumbs. Sentry adds its trace headers to same-origin requests only,
so none reach Open-Meteo. The service worker caches no cross-origin answer.

## Two releases

An installed copy of the app can keep running old code until its user accepts the update, so
the routes are not removed with the change that stops calling them.

1. **The client switches.** The module, the loader, the card's line and the policy. The
   server routes stay.
2. **The server code goes,** after the first is live. Both `/api/weather/*` routes (the
   client never calls `/current`), `fetchOpenMeteo`, the weather builders, the
   `OPEN_METEO_*` settings and the `openMeteo` metrics. `toFiniteNumber` stays, as air
   quality and wger use it. The upstream rate limit's tests move to the air-quality route,
   and `README.md`, `env.example` and `CLAUDE.md` are brought up to date.

A copy still on old code after the second release shows the weather as unavailable until it
updates.

## Testing

- Unit tests for `weather.js`: the request's URL and options, the mapping, each threshold
  on both sides, absent readings staying `null`, a measured zero surviving, and each
  failure.
- Rows in the client's numeric-coercion contract test for the new readings.
- In the first release only, a contract test that runs the client's recommendation and the
  server's on the same readings. It is deleted with the server code.
- A server test for the new `connect-src` entry.
- One E2E test in the `deployable` project, the only one that sees the policy: with
  geolocation granted and Open-Meteo's answer stubbed, the card shows the reading.
- After each release, the live card is checked in a browser.

## Not included

- A cache in the browser beyond the last reading the app already keeps.
- A second weather provider, or the server as a fallback.
