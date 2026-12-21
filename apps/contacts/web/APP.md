# Contacts (`contacts`)

Use `app_run(app_id="contacts", code)` in the open app.
For direct database access, read `help/database.md` via `app_help(app_id="contacts", topic="database")` before using `db_sql` with `database="contacts"`.

## Unified Command Registry

- L1 shortcuts remain available directly on `app`.
- L2 discovery with `app.commands()` returns `{ total, groups: { group: [ids] } }`.
- Pass one group, comma-separated groups such as `'contact,tag'`, `'all'` or `'*'` for `{ commands: [{ id, group, summary, args }] }`.
- Other keywords search IDs, groups, summaries and argument names without regard to case.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Unknown IDs throw with nearby suggestions.
- Groups include `contact`, `tag`, `view`, `import`, `export`.

## L1 shortcuts

- `app.overview()`, `app.listContacts()`, `app.getContact(id)` and `app.store` read the current book.
- Await `app.saveContact(contact)`, `app.saveMany(contacts)` and `app.deleteContact(id)` for writes.

## Constants & Direct-Build Reference (Zero-Probe)

- Supply a first or last name, nickname, company, email or phone. Use `jobTitle` for role, `YYYY-MM-DD` for birthday and strings in `tags`.
- Entries in `emails`, `phones` and `urls` use `{ value, label }`. Default labels are `Personal`, `Mobile` and `Website` respectively.
- `contact.save` creates an ID if omitted or replaces a full record. Use `contact.update` with `contactId` and `patch` for partial edits. Batch saves report `saved` and `failed`.
- `contact.list` and `export.vcard` accept `query`, `tag`, `favoritesOnly` and `sort` (`first` by default, `last`, `recent` or `created`).
- In one run, save a tagged contact and export the matching group as vCard 3.0 text.

```js
await app.exec('contact.save', { contact: {
  firstName: 'Alex', emails: [{ value: 'alex@example.com' }], tags: ['Launch']
} });
return (await app.exec('export.vcard', { tag: 'Launch' })).text;
```
