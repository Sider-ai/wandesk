# Music Studio (`music-studio`)

Use `app_run(app_id="music-studio", code)` to work in the live editor.

## Unified Command Registry

- L1 shortcuts include `app.overview()`, `await app.saveToCloud()`, `await app.undo()` and `await app.redo()`.
- L2 discovery with `app.commands()` returns `{ total, groups }`, with command IDs grouped by name.
- Pass one group, `"pattern,playlist"`, `"all"` or `"*"` for `{ commands: [{ id, group, summary, args }] }`.
- Other keywords search IDs, groups, summaries and argument names.
- `await app.exec(id, args)` returns `{ ok: true, id, ...result }`. Unknown IDs raise an error with suggestions.
- Use `project.overview`, `project.save`, `history.undo` and `history.redo` for the same shortcuts through L2.
- Use `app.app` for the original studio controller.

## Constants & Direct-Build Reference (Zero-Probe)

- New projects start at 130 BPM, 4/4, with 16 playlist tracks and one empty pattern. Set 10 to 522 BPM with `project.tempo`.
- The starter rack contains Kick, Clap, Closed Hat and Snare. Channel types are `synth`, `drum`, `sampler` and `audio`. Use `channel.add` for synth or drum.
- Time starts at tick 0. A quarter note spans 96 ticks, a sixteenth 24 and a 4/4 bar 384. Track indices start at 0.
- Notes use MIDI key 0 to 127 (middle C is 60), position `pos`, duration `len` and velocity `vel` from 0 to 1 (default 0.78).
- One-shot workflow — add a synth, select a fresh pattern with `pattern.add`, append notes and place a clip. The clip defaults to track 0, tick 0 and 384 ticks.
- Use `transport.play` with mode `pattern` (initial) or `song` and `transport.stop` to stop.

```js
const { channelId } = await app.exec('channel.add', { type: 'synth', name: 'Lead' });
await app.exec('pattern.add', { name: 'Hook' });
const notes = [60, 64, 67, 72].map((key, i) => ({ key, pos: i * 96, len: 84 }));
await app.exec('pattern.notes', { channelId, notes });
return await app.exec('playlist.place');
```
