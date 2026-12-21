# Tasks (`tasks`)

Organize lists, schedule recurring tasks, manage subtasks, publish shared lists, and review completed work.

Use `app` directly in asynchronous `app_run` code.

## Constants & Direct-Build Reference (Zero-Probe)

- `priority` accepts `none` (0, default), `low` (1), `medium` (2) or `high` (3).
- Filter `task.list` by `done: false` (open, default for new tasks) or `done: true` (completed). Change status with `task.complete` and pass its `undoId` as `id` to `task.reopen`. Completion advances repeating tasks and logs the occurrence.
- Use `due` as `YYYY-MM-DD` or `null` to clear. Local `dueTime` (`HH:mm`) and `reminder` (0–40320 minutes before due) require a date.
- Each task belongs to one list via `listId` (defaults to the configured or first list). Nest checklist items in `subtasks: [{title, done?, id?}]`. IDs are generated when omitted.
- In one `app_run`, reuse a known list ID or create the list once, await each `task.create` with its subtasks and return task IDs plus the pending write count.

## Unified Command Registry (Discover Any Feature)

Tasks exposes a 2-layer Command Registry (`group.action`) across `task`, `list`, `view`, and `data`.

- `app.commands()` lists groups and command IDs.
- `app.commands(query)` returns parameter schemas for `"all"`, a group, comma-separated groups such as `"task,list"`, or a keyword such as `"priority"`.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Use `result.task.id` or `result.list.id` for subsequent edits. Invalid requests throw errors.

**Rule** — Call `app.commands("<keyword>")` before reporting that a capability is unsupported.

## Fast-Lane L1 Shortcuts

- `app.listLists()` and `app.listTasks()` return the current lists and tasks.
- `await app.addList({ name, icon?, slot? })` creates a list with color slot 1 through 8.
- `await app.addTask({ title, listId?, priority?, due?, notes? })` creates a task. Use numeric priorities for shortcuts.
- `await app.updateTask(id, patch)`, `await app.completeTask(id, opts?)` and `await app.deleteTask(id)` modify a task.
- `await app.flush()` retries queued writes and returns the remaining count. `app.store` exposes the live store.

## Example (Create a List and Batch of Tasks)

```js
const { list } = await app.exec("list.create", { name: "Quarterly review" });
const tasks = [
  { title: "Verify budget", priority: "high", due: "2026-12-15", subtasks: [{ title: "Check invoices" }] },
  { title: "Draft summary", due: "2026-12-16", dueTime: "15:00" }
];
const ids = [];
for (const item of tasks) {
  const { task } = await app.exec("task.create", { ...item, listId: list.id });
  ids.push(task.id);
}
return { ids, pending: await app.flush() };
```

## Deep-Dive Topics (`app_help("tasks", topic)`)

- [Database](help/database.md) (`database`) Read before using `db_sql` with `database="tasks"`. Check relationships and revisions before writing. No open window is required.
