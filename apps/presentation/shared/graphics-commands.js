// Rank misspelled command IDs by Levenshtein distance.
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const char of a) {
    let diagonal = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(above + 1, row[j - 1] + 1, diagonal + Number(char !== b[j - 1]));
      diagonal = above;
    }
  }
  return row[b.length];
}

export function createRegistry(register) {
  const handlers = new Map();
  const groups = {};
  const schemas = [];
  register((id, summary, args, run) => {
    const group = id.split('.')[0];
    if (handlers.has(id)) throw new Error(`Duplicate command: ${id}`);
    handlers.set(id, run);
    (groups[group] ??= []).push(id);
    schemas.push({ id, group, summary, args });
  });

  function commands(query) {
    const q = String(query ?? '').trim().toLowerCase();
    if (!q) return { total: schemas.length, groups: structuredClone(groups) };
    const wanted = q.split(',').map(s => s.trim());
    const matches = schemas.filter(({ id, group, summary, args }) => {
      if (q === '*' || q === 'all') return true;
      if (wanted.length > 1 || Object.hasOwn(groups, q)) return wanted.includes(group);
      return [id, group, summary, ...Object.keys(args)].some(s => s.toLowerCase().includes(q));
    });
    return { commands: structuredClone(matches) };
  }

  async function exec(id, args = {}) {
    const run = handlers.get(id);
    if (!run) {
      const input = String(id).toLowerCase();
      const nearby = schemas.map(({ id }) => ({ id, score: distance(input, id.toLowerCase()) }))
        .sort((a, b) => a.score - b.score).slice(0, 3).map(item => item.id);
      throw new Error(`Unknown command "${id}". Did you mean ${nearby.join(', ')}?`);
    }
    const result = await run(args ?? {});
    if (result?.ok === false) throw new Error(result.error || `${id} failed`);
    return { ...result, ok: true, id };
  }
  return { commands, exec };
}
