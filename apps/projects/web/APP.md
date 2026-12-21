# Projects (`projects`)

Use `app_run(app_id="projects", code)` in the open app.
For direct database access, read `help/database.md` via `app_help(app_id="projects", topic="database")` before using `db_sql` with `database="projects"`.

## Unified Command Registry

- L1 shortcuts remain available directly on `app`.
- L2 discovery with `app.commands()` returns `{ total, groups: { group: [ids] } }`.
- Pass one group, comma-separated groups such as `'project,board'`, `'all'` or `'*'` for `{ commands: [{ id, group, summary, args }] }`.
- Other keywords search IDs, groups, summaries and argument names without regard to case.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Unknown IDs throw with nearby suggestions.
- Groups include `project`, `board`, `task`, `view`, `export`.

## L1 shortcuts

- `app.overview()`, `app.listProjects()`, `await app.createProject({ name, color })`, `app.getProject(projectId)` and `app.store`. Use `project.get` to load an unopened board.
- `app.addTask(projectId, columnId, patch)`, `app.updateTask(projectId, taskId, patch)`, `app.moveTask(projectId, taskId, toColumnId, toIndex)` and `app.deleteTask(projectId, taskId)`.
- `await app.flush()` or `await app.saveToCloud()` flushes debounced edits.

## Constants & Direct-Build Reference (Zero-Probe)

- New columns are `To do`, `In progress` and `Done`, in order. Only the last starts marked done. Use IDs or exact names. `task.add` defaults to the first column.
- Task fields include `title`, `description`, `labelIds`, `assigneeIds`, `startDate` and `dueDate`. Dates default to `null` and use `YYYY-MM-DD`. Priority defaults to `null` or accepts `urgent`, `high`, `medium`, `low`.
- `task.move` appends unless given a zero-based `toIndex`. Tabs are `board` (default), `timeline`, `milestones` and `list`.
- In one run, create a board, add tasks and flush. Check `pendingUploads` for queued writes. `export.backup` excludes attachment files.

```js
const { project } = await app.exec('project.create', { name: 'Launch', color: '#2563eb' });
await app.exec('task.add', { projectId: project.id, patch: { title: 'Review copy', priority: 'high' } });
return await app.exec('project.save');
```
