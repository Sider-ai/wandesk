# Wiki (`wiki`)

Use `app_run(app_id="wiki", code)` in the open app.
For direct database access, read `help/database.md` via `app_help(app_id="wiki", topic="database")` before using `db_sql` with `database="wiki"`.

## Unified Command Registry

- L1 shortcuts remain available directly on `app`.
- L2 discovery with `app.commands()` returns `{ total, groups: { group: [ids] } }`.
- Pass one group, comma-separated groups such as `'space,page'`, `'all'` or `'*'` for `{ commands: [{ id, group, summary, args }] }`.
- Other keywords search IDs, groups, summaries and argument names without regard to case.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Unknown IDs throw with nearby suggestions.
- Groups include `space`, `page`, `database`, `view`, `export`.

## L1 shortcuts

- `app.overview()`, `app.listSpaces()` (the live Map), `await app.saveToCloud()`, `app.ws` and `app.ui`.
- `await app.createPage(space, options)` returns an ID string. Use `app.openPage(space, pageId)` to navigate. Pass a space object or `null` for personal.

## Constants & Direct-Build Reference (Zero-Probe)

- Omit `spaceId` for personal. Defaults are `parent: null`, `title: ''` and `kind: 'page'`. Set `parent` to a page ID in the same space to nest a page.
- `kind: 'database'` starts with a table and a multi-select Tags property. View types are `table`, `board`, `list`, `gallery` and `calendar`.
- `page.search` defaults to 50 hits. `export.markdown` returns body text. `export.page` downloads `md` (default) or `html`.
- In one run, create a page, append Markdown, open it and check the flush result for `status` and `unsaved`.

```js
const { pageId } = await app.exec('page.create', { title: 'Release notes' });
await app.exec('page.append', { pageId, markdown: '## Changes\n- Updated onboarding' });
await app.exec('page.open', { pageId });
return await app.exec('space.save');
```
