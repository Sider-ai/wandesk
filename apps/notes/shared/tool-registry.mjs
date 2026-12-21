// Providers can reflect commands registered after the Wandesk API is exposed.
export function createRegistry(definitions) {
  function commands(query) {
    const defs = definitions();
    const groups = Object.create(null);
    for (const d of defs) (groups[d.group] ??= []).push(d);
    const q = String(query ?? '').trim().toLowerCase();
    if (!q) {
      return {
        total: defs.length,
        groups: Object.fromEntries(Object.entries(groups).map(([group, list]) => [group, list.map(d => d.id)])),
      };
    }
    const wanted = q.split(',').map(s => s.trim());
    const matches = defs.filter(({ id, group, summary, args }) => {
      if (q === '*' || q === 'all') return true;
      if (wanted.length > 1 || groups[q]) return wanted.includes(group);
      return [id, group, summary, ...Object.keys(args)].some(s => s.toLowerCase().includes(q));
    });
    return { commands: structuredClone(matches.map(({ id, group, summary, args }) => ({ id, group, summary, args }))) };
  }

  async function exec(id, args = {}) {
    const defs = definitions();
    const cmd = defs.find(d => d.id === id);
    if (!cmd) {
      const input = String(id).toLowerCase();
      const near = defs.map(d => ({ id: d.id, score: distance(input, d.id.toLowerCase()) }))
        .sort((a, b) => a.score - b.score).slice(0, 3).map(d => d.id);
      throw new Error(`Unknown command "${id}". Did you mean ${near.join(', ')}?`);
    }
    const result = await cmd.run(args ?? {});
    if (result?.ok === false) throw new Error(result.content || `Failed to execute ${id}`);
    return { ok: true, id, ...result };
  }
  return { commands, exec };
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(old + 1, row[j - 1] + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = old;
    }
  }
  return row[b.length];
}

export function toolCommands(tools, groupFor, run) {
  return tools.map(({ name, description, parameters }) => ({
    id: name, group: groupFor(name), summary: description.split('. ')[0],
    args: Object.fromEntries(Object.entries(parameters.properties).map(([key, schema]) =>
      [key, { ...schema, required: parameters.required?.includes(key) ?? false }])),
    run: args => run(name, args),
  }));
}

export function shortcuts(registry, ids) {
  return Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, () => registry.exec(id)]));
}
