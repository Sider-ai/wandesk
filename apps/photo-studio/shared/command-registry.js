// Keep the public schemas independent of the callbacks and live document.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const char of a) {
    const next = [row[0] + 1];
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(char !== b[j])));
    }
    row = next;
  }
  return row[b.length];
}

export function createCommandRegistry(register) {
  const entries = new Map();
  const groups = {};
  function add(id, summary, args, run) {
    const group = id.split('.')[0];
    if (entries.has(id)) throw new Error('Duplicate command ' + id);
    (groups[group] ??= []).push(id);
    entries.set(id, { schema: { id, group, summary, args: args ?? {} }, run });
  }
  register(add);

  function commands(query) {
    const q = String(query ?? '').trim().toLowerCase();
    if (!q) return { total: entries.size, groups: structuredClone(groups) };
    const wanted = q.split(',').map(s => s.trim()).filter(Boolean);
    const matches = [...entries.values()].map(entry => entry.schema).filter(({ id, group, summary, args }) => {
      if (q === '*' || q === 'all') return true;
      if (wanted.length > 1 || Object.hasOwn(groups, q)) return wanted.includes(group);
      return [id, group, summary, ...Object.keys(args)].some(s => s.toLowerCase().includes(q));
    });
    return { commands: structuredClone(matches) };
  }

  async function exec(id, args = {}) {
    const entry = entries.get(id);
    if (!entry) {
      const query = String(id).toLowerCase();
      const near = [...entries.keys()].map(key => ({ key, score: distance(query, key) }))
        .sort((a, b) => a.score - b.score).slice(0, 3).map(item => item.key);
      throw new Error(`Unknown command "${id}". Did you mean ${near.join(', ')}?`);
    }
    const result = await entry.run(args ?? {});
    return result && typeof result === 'object' ? { ok: true, id, ...result } : { ok: true, id, result };
  }
  return { commands, exec };
}

export const commandRegistry = createCommandRegistry;

export function createRegistry(shortcuts, register) {
  return {
    ...shortcuts,
    ...createCommandRegistry((add) => {
      if (shortcuts?.overview) {
        add('project.overview', 'Inspect the current project', {}, shortcuts.overview);
      }
      if (shortcuts?.saveToCloud) {
        add('project.save', 'Save pending changes to the cloud', {}, async () => {
          if (await shortcuts.saveToCloud() === false) throw new Error('Cloud save failed');
          return { saved: true };
        });
      }
      if (shortcuts?.undo) {
        add('history.undo', 'Undo the last edit', {}, shortcuts.undo);
      }
      if (shortcuts?.redo) {
        add('history.redo', 'Redo the last undone edit', {}, shortcuts.redo);
      }
      register(add);
    }),
  };
}
