# Calendar (`calendar`)

Schedule events and tasks, manage recurring meetings, import or export iCalendar data, and navigate the calendar.

Use `app` directly in asynchronous `app_run` code.

## Constants & Direct-Build Reference (Zero-Probe)

- Use `YYYY-MM-DD` (local midnight), `YYYY-MM-DDTHH:mm:ss` (local unless suffixed with Z or an offset) or epoch milliseconds. Timed events default to one hour. Set `allDay: true` and use the following midnight as the exclusive end.
- `view.show` accepts `day`, `4day`, `week`, `month`, `year` or `agenda`. Omitting `view` keeps the current view.
- Set `recurrence.freq` to `daily`, `weekly`, `monthly` or `yearly`. Use `interval` (default 1), optional `count` or `until`, and weekly `byWeekday` (0 Sunday through 6 Saturday, defaults to the start weekday). Set `recurrence: null` to clear.
- Event `color` keys are `indigo` (default), `blue`, `violet`, `pink`, `red`, `orange`, `green`, `teal` and `graphite`.
- In one `app_run`, await `event.create` for each event, collect `event.id` and show the target date once. `event.list` returns masters by default or occurrences for `[from, to)`. Use an occurrence ID for one edit or add `future: true` for the remaining series.

## Unified Command Registry (Discover Any Feature)

Calendar exposes a 2-layer Command Registry (`group.action`) across `event`, `task`, and `view`.

- `app.commands()` lists groups and command IDs.
- `app.commands(query)` returns parameter schemas for `"all"`, a group, comma-separated groups such as `"event,view"`, or a keyword such as `"reminders"`.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Use `result.event.id` or `result.task.id` for subsequent edits. Invalid requests throw errors.

**Rule** — Call `app.commands("<keyword>")` before reporting that a capability is unsupported.

## Fast-Lane L1 Shortcuts

- `app.listEvents(from?, to?)` reads events. Use Date objects or ISO strings for ranges.
- `await app.saveEvent({ id?, title, start, end, allDay?, location?, description?, color? })` saves an event. Pass epoch milliseconds to this shortcut.
- `await app.deleteEvent(id)` deletes a stored event.
- `app.listTasks()` and `await app.saveTask({ id?, title, due?, done?, notes? })` read and save calendar tasks. Pass milliseconds for due dates.
- `app.showDate(date, view?)` displays a day, 4day, week, month, year or agenda view. The default is week.
- `app.store` and `app.ui` expose the live store and controller.

## Example (Create a Batch and Show Its Week)

```js
const events = [
  { title: "Product sync", start: "2026-12-14T10:00:00", recurrence: { freq: "weekly", count: 4 } },
  { title: "Design review", start: "2026-12-15T14:00:00", color: "teal", reminders: [15] }
];
const ids = [];
for (const item of events) ids.push((await app.exec("event.create", item)).event.id);
await app.exec("view.show", { date: events[0].start, view: "week" });
return ids;
```

## Deep-Dive Topics (`app_help("calendar", topic)`)

- [Database](help/database.md) (`database`) Read before using `db_sql` with `database="calendar"`. Check relationships and revisions before writing. No open window is required.
