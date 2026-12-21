# Weather

## Unified Command Registry

- L1 shortcuts are `await app.overview()` and `await app.saveToCloud()`, mapped to `project.overview` and `project.save`.
- L2 discovery with `app.commands()` returns `{ total, groups }`, with IDs grouped by name.
- Pass one group, comma-separated groups, `"all"` or `"*"` for `{ commands: [{ id, group, summary, args }] }`.
- A keyword matches IDs, groups, summaries and argument names. Matching ignores case.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Unknown IDs throw with nearby suggestions.

## Constants & Direct-Build Reference (Zero-Probe)

- An empty city list starts with New York at `40.7128, -74.006`. The default city opens first.
- `query.forecast` accepts numeric `lat` (-90 to 90) and `lon` (-180 to 180) for a one-shot lookup without changing favorites. Omit both to refresh the active city.
- Open-Meteo uses the local timezone and seven forecast days. `now` includes temperature and feels-like in Celsius, humidity in percent, wind in km/h, WMO code and `isDay`. Each day has `date, code, min, max`.
- `query.current` reads the display. Sky values are `clear, cloud, rain, snow, thunder, fog`.
- `query.search` takes `{ query }` and returns up to five candidates. Pass one `{ name, lat, lon }` to `city.add` to save and select it. Differences under 0.01 degrees on both axes reuse a city.
- Use a numeric `cityId` from `city.list` with `city.switch`, `city.default` or `city.remove`. Keep at least one city. Changes automatically save to Wandesk KV under `cities`.
- `view.search` accepts an optional `query`. `view.close` dismisses search.

```js
const { now, days } = await app.exec("query.forecast", { lat: 35.6762, lon: 139.6503 });
```
