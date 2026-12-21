// Application models declare scalar columns and named child relations. Extra
// scalar fields survive imports. Nested records always have their own rows.
const base = {
  scopeKey: 'text',
  rowKey: 'text',
  recordId: 'text',
  parentKey: 'text',
  parentRecordId: 'text',
  relationKey: 'text',
  positionIndex: 'number',
  shape: 'text',
  attributes: 'text',
};
const header = 'partitions';
const root = '$';
const object = (value) => value !== null && typeof value === 'object';
const conflict = () =>
  Object.assign(new Error('Data changed on another device. Reload before saving.'), { status: 409 });
const column = (token) => token.replace(/^[#!]/, '');

export function fieldsOf(spec) {
  return Object.fromEntries(
    (spec || '')
      .split(/\s+/)
      .filter(Boolean)
      .map((token) => [column(token), /^[#!]/.test(token) ? 'number' : 'text']),
  );
}

function encode(model, key, input) {
  const rows = new Map();
  const fields = new Map();
  function visit(value, table, parentKey, parentRecordId, relationKey, positionIndex, isList) {
    const record = object(value) && !Array.isArray(value);
    const identity = record ? (value.id ?? value[model.ids?.[table]]) : null;
    const recordId = String(identity ?? (isList ? positionIndex : key));
    const path = parentKey + '/' + encodeURIComponent(relationKey) + '/';
    let rowKey = path + encodeURIComponent(recordId);
    if (rows.has(rowKey)) rowKey += ':' + positionIndex;
    const shape = { keys: [], nested: {}, booleans: [], numeric: [] };
    const attrs = {};
    const data = { scopeKey: key, rowKey, recordId, parentKey, parentRecordId, relationKey, positionIndex };
    const cols = fields.get(table) ?? fieldsOf(model.tables[table]);
    fields.set(table, cols);
    if (!record && !Array.isArray(value)) {
      shape.primitive = true;
      data.scalar = value == null ? null : String(value);
      shape.type = typeof value;
    } else {
      if (Array.isArray(value)) shape.array = true;
      for (const [name, v] of Object.entries(value)) {
        shape.keys.push(name);
        if (object(v)) {
          const child = model.children?.[table + '.' + name] ?? 'details';
          const map = model.maps?.[table + '.' + name];
          const many = Array.isArray(v);
          const items = map
            ? Object.entries(v).map(([k, item]) => ({ [map[0]]: k, [map[1]]: item }))
            : many
              ? v
              : [v];
          Object.defineProperty(shape.nested, name, { value: map ?? many, enumerable: true });
          items.forEach((item, i) => visit(item, child, rowKey, recordId, name, i, many || !!map));
        } else if (name === 'id' && v != null) {
          if (typeof v === 'number') shape.numeric.push(name);
        } else if (Object.hasOwn(cols, name) && (cols[name] === 'text' || typeof v !== 'string')) {
          data[name] = typeof v === 'boolean' ? Number(v) : v;
          if (typeof v === 'boolean') shape.booleans.push(name);
          if (typeof v === 'number' && cols[name] === 'text') shape.numeric.push(name);
        } else {
          Object.defineProperty(attrs, name, { value: v, enumerable: true });
        }
      }
    }
    data.attributes = JSON.stringify(attrs);
    data.shape = JSON.stringify(shape);
    rows.set(rowKey, { table, data });
  }
  const table = model.resolve(key);
  if (!Object.hasOwn(model.tables, table)) throw new Error('Unknown collection: ' + key);
  const dictionary = model.dictionaries?.[table];
  if (dictionary) input = { rows: Object.entries(input).map(([id, row]) => ({ ...row, [dictionary]: id })) };
  const many = Array.isArray(input);
  (many ? input : [input]).forEach((item, i) => visit(item, table, '', '', root, i, many));
  return { rows, many, table };
}

function decode(rows, many) {
  const children = new Map();
  for (const { data } of rows.values()) {
    if (!children.has(data.parentKey)) children.set(data.parentKey, new Map());
    const parent = children.get(data.parentKey);
    if (!parent.has(data.relationKey)) parent.set(data.relationKey, []);
    parent.get(data.relationKey)[data.positionIndex] = data;
  }
  function read(parent, field, multiple) {
    const items = (children.get(parent)?.get(field) ?? []).map((row) => {
      const shape = JSON.parse(row.shape);
      if (shape.primitive) {
        if (row.scalar === null) return null;
        return shape.type === 'number'
          ? Number(row.scalar)
          : shape.type === 'boolean'
            ? row.scalar === 'true'
            : row.scalar;
      }
      const attrs = JSON.parse(row.attributes);
      const values = shape.keys.map((name) => {
        if (Object.hasOwn(shape.nested, name)) return [name, read(row.rowKey, name, shape.nested[name])];
        if (Object.hasOwn(attrs, name)) return [name, attrs[name]];
        const v = name === 'id' ? row.recordId : row[name];
        return [
          name,
          shape.numeric.includes(name) ? Number(v) : shape.booleans.includes(name) ? !!Number(v) : v,
        ];
      });
      return shape.array ? values.map((pair) => pair[1]) : Object.fromEntries(values);
    });
    if (Array.isArray(multiple))
      return Object.fromEntries(items.map((item) => [item[multiple[0]], item[multiple[1]]]));
    return multiple ? items : items[0];
  }
  return read('', root, many);
}

const unique = (...fields) => ({ fields, unique: true });
const select = (table, where, offset = 0) => ({
  action: 'select',
  table,
  options: { where, offset, limit: 500, asc: true },
});
const create = (table, fields, indexes) => ({ action: 'createTable', table, fields, indexes });
const change = (table, row, values) =>
  row
    ? { action: values ? 'update' : 'delete', table, id: row.id, revision: row.revision, values }
    : { action: 'insert', table, values };

// One instance per open store. A partition revision guards the whole read
// set (including empty lists). Row revisions also catch manual edits.
export function openSpace(model, sdk = () => globalThis.wandesk) {
  const snapshots = new Map();
  // A device cache stores the revisions it observed, never a writable copy
  // of database row ids. Re-read on first write after an offline restart.
  const restored = new Map();
  const tables = { ...model.tables, details: '' };
  const transaction = async (ops) => (await sdk().db.transaction(ops)).results;
  let ready,
    tail = Promise.resolve(),
    pending;
  function schema() {
    const ops = [
      create(
        header,
        {
          scopeKey: 'text',
          entity: 'text',
          many: 'number',
          members: 'text',
          stamp: 'text',
          modified: 'number',
          expiresAt: 'number',
          byteSize: 'number',
        },
        [unique('scopeKey')],
      ),
    ];
    for (const [name, spec] of Object.entries(tables)) {
      const fields = fieldsOf(spec);
      for (const field of Object.keys(fields)) {
        if (Object.hasOwn(base, field) || ['id', 'revision', 'scalar'].includes(field))
          throw new Error('Reserved column ' + field);
      }
      const indexes = [
        unique('scopeKey', 'rowKey'),
        { fields: ['recordId'] },
        { fields: ['parentRecordId'] },
      ];
      for (const field of Object.keys(fields)
        .filter((f) => /Id$|^date$/.test(f))
        .slice(0, 8))
        indexes.push({ fields: [field] });
      ops.push(create(name, { ...base, scalar: 'text', ...fields }, indexes));
    }
    return transaction(ops);
  }
  function serialize(work) {
    const job = tail.then(async () => {
      await (ready ??= schema().catch((e) => {
        ready = null;
        throw e;
      }));
      return work();
    });
    tail = job.catch(() => {});
    return job;
  }
  async function pages(ops) {
    if (!ops.length) return [];
    const results = await transaction(ops);
    const more = [];
    results.forEach(({ rows, total }, i) => {
      for (let n = rows.length; n < total; n += 500)
        more.push([i, select(ops[i].table, ops[i].options.where, n)]);
    });
    for (let n = 0; n < more.length; n += 8) {
      const chunk = more.slice(n, n + 8);
      const next = await transaction(chunk.map((pair) => pair[1]));
      next.forEach(({ rows }, i) => results[chunk[i][0]].rows.push(...rows));
    }
    return results.map((r) => r.rows);
  }
  async function load(where) {
    const [heads] = await pages([select(header, where)]);
    const states = new Map(heads.map((head) => [head.scopeKey, { head, rows: new Map() }]));
    const names = [...new Set(heads.flatMap((head) => JSON.parse(head.members)))];
    if (names.some((t) => !Object.hasOwn(tables, t))) throw new Error('Invalid collection schema');
    const groups = await pages(names.map((name) => select(name, where)));
    groups.forEach((group, i) => {
      for (const data of group) states.get(data.scopeKey)?.rows.set(data.rowKey, { table: names[i], data });
    });
    if (heads.length && names.length) {
      const [current] = await pages([select(header, where)]);
      if (
        heads.length !== current.length ||
        current.some((row) => states.get(row.scopeKey)?.head.stamp !== row.stamp)
      )
        throw conflict();
    }
    for (const [key, state] of states) {
      restored.delete(key);
      snapshots.set(key, state);
    }
    return states;
  }
  const expired = (head) => head?.expiresAt && head.expiresAt * 1000 <= Date.now();
  function valueOf(state) {
    if (!state?.head || expired(state.head)) return null;
    const value = decode(state.rows, state.head.many);
    const field = model.dictionaries?.[state.head.entity];
    if (!field) return value;
    return Object.fromEntries(value.rows.map(({ [field]: key, ...row }) => [key, row]));
  }
  const empty = () => ({ rows: new Map() });
  async function fetchOne(key) {
    const states = await load({ scopeKey: key });
    restored.delete(key);
    if (!states.size) snapshots.set(key, empty());
    return valueOf(states.get(key));
  }
  async function commit(entries, stamps = new Map(), expiry = new Map()) {
    const operations = [],
      apply = [];
    const stage = (op, fn) => {
      operations.push(op);
      apply.push(fn);
    };
    const next = new Map();
    for (const [key, input] of entries) {
      if (!snapshots.has(key) && restored.has(key)) {
        const expected = restored.get(key);
        const current = await fetchOne(key);
        if (api.stamp(key) !== expected) {
          if (JSON.stringify(current) === JSON.stringify(input ?? null)) continue;
          snapshots.delete(key);
          restored.set(key, expected);
          throw conflict();
        }
      } else if (input === undefined && !snapshots.has(key)) await fetchOne(key);
      const old = snapshots.get(key) ?? empty();
      const state = empty();
      next.set(key, state);
      const removed = input === undefined;
      const { rows, many, table } = removed ? empty() : encode(model, key, input);
      const members = [...new Set([...rows.values()].map((r) => r.table))];
      if (!removed || old.head) {
        stage(
          change(
            header,
            old.head,
            removed
              ? null
              : {
                  scopeKey: key,
                  entity: table,
                  many: Number(many),
                  members: JSON.stringify(members),
                  stamp: stamps.get(key) ?? crypto.randomUUID(),
                  byteSize: model.measure?.(input) ?? null,
                  modified: Math.max(Date.now(), (old.head?.modified || 0) + 1),
                  expiresAt: expiry.get(key) ?? 0,
                },
          ),
          (head) => {
            if (!removed) state.head = head;
          },
        );
      }
      for (const [id, prior] of old.rows) {
        if (rows.get(id)?.table !== prior.table) stage(change(prior.table, prior.data, null), () => {});
      }
      for (const [id, item] of rows) {
        const prior = old.rows.get(id);
        const prev = prior?.table === item.table ? prior.data : null;
        const values = item.data;
        if (prev) {
          for (const name of Object.keys(prev)) {
            if (name === 'id' || name === 'revision') continue;
            if ((values[name] ?? null) === prev[name]) delete values[name];
            else values[name] ??= null;
          }
          if (!Object.keys(values).length) {
            state.rows.set(id, prior);
            continue;
          }
        }
        stage(change(item.table, prev, values), (data) => state.rows.set(id, { table: item.table, data }));
      }
    }
    if (operations.length) (await transaction(operations)).forEach((res, i) => apply[i](res));
    for (const [key, state] of next) snapshots.set(key, state);
  }
  function save(key, value, expiresAt) {
    if (!pending) {
      const batch = new Map(),
        expiry = new Map();
      pending = { batch, expiry, job: serialize(() => commit(batch, undefined, expiry)) };
      queueMicrotask(() => {
        pending = null;
      });
    }
    pending.expiry.set(key, expiresAt);
    pending.batch.set(key, value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
    return pending.job;
  }
  const pref = (key) => model.preference?.(key);
  const setting = (key) => 'space:' + key;
  function patch(key, changes, remove) {
    return serialize(async () => {
      const value = (pref(key) ? await sdk().kv.get(setting(key)) : await fetchOne(key)) ?? {};
      for (const [path, item] of changes) {
        const names = path.split('.');
        if (names.some((n) => !n || ['__proto__', 'constructor', 'prototype'].includes(n)))
          throw new Error('Invalid field path');
        const last = names.pop();
        let target = value;
        for (const name of names) {
          if (remove && !object(target[name])) {
            target = null;
            break;
          }
          target = target[name] ??= {};
        }
        if (!target) continue;
        if (remove) delete target[last];
        else target[last] = item;
      }
      if (pref(key)) await sdk().kv.set(setting(key), value);
      else await commit([[key, value]]);
      return value;
    });
  }
  const api = {
    update(key, changes) {
      return patch(key, Object.entries(changes), false);
    },
    remove(key, ...paths) {
      return patch(
        key,
        paths.map((path) => [path]),
        true,
      );
    },
    expire(key, seconds) {
      return serialize(async () => {
        const value = await fetchOne(key);
        if (value != null)
          await commit([[key, value]], undefined, new Map([[key, Math.floor(Date.now() / 1000) + seconds]]));
      });
    },
    stat(key) {
      return serialize(async () => {
        const [[head]] = await pages([select(header, { scopeKey: key })]);
        return head && !expired(head) ? head : null;
      });
    },
    readVersion(key) {
      return serialize(async () => ({ value: await fetchOne(key), stamp: api.stamp(key) }));
    },
    conditional(key, expected, value, stamp = crypto.randomUUID()) {
      return serialize(async () => {
        await fetchOne(key);
        if (api.stamp(key) !== expected) throw conflict();
        await commit([[key, value]], new Map([[key, stamp]]));
        return stamp;
      });
    },
    ready() {
      return serialize(() => {});
    },
    versions() {
      const versions = new Map(restored);
      for (const [key, { head }] of snapshots) {
        if (head) versions.set(key, head.stamp);
      }
      return Object.fromEntries(versions);
    },
    restoreVersions(versions) {
      for (const [key, stamp] of Object.entries(versions ?? {})) {
        if (!snapshots.has(key)) restored.set(key, stamp);
      }
    },
    modified(key) {
      return snapshots.get(key)?.head?.modified ?? null;
    },
    stamp(key) {
      return snapshots.get(key)?.head?.stamp ?? null;
    },
    get(key) {
      if (Array.isArray(key)) return Promise.all(key.map((k) => api.get(k)));
      return pref(key) ? sdk().kv.get(setting(key)) : serialize(() => fetchOne(key));
    },
    set(key, value, expiresAt) {
      if (Array.isArray(key))
        return Promise.all(key.map((item) => api.set(item.key, item.value, item.expireAt)));
      return pref(key) ? sdk().kv.set(setting(key), value) : save(key, value, expiresAt);
    },
    del(key) {
      return pref(key) ? sdk().kv.del(setting(key)) : save(key, undefined);
    },
    list(pattern = '', values = false) {
      return serialize(async () => {
        const paged = object(pattern);
        const opts = paged ? pattern : { pattern, returnValues: values };
        const prefix = (opts.pattern ?? '').replace(/\*$/, '');
        const where = prefix ? { scopeKey: { gte: prefix, lt: prefix + '\u{10ffff}' } } : {};
        const states = await load(where);
        const keys = [...states.keys()].filter((k) => !expired(states.get(k).head)).sort();
        if (opts.reverse) keys.reverse();
        const offset = Number(opts.cursor || 0);
        const chosen = paged ? keys.slice(offset, offset + (opts.limit || 1000)) : keys;
        const items = chosen.map((key) =>
          opts.returnValues ? { key, value: valueOf(states.get(key)) } : key,
        );
        const end = offset + items.length;
        return paged ? { items, cursor: end < keys.length ? String(end) : null } : items;
      });
    },
    incr(key, delta = 1) {
      return serialize(async () => {
        for (let attempt = 0; ; attempt++) {
          let value = await fetchOne(key);
          if (object(delta)) {
            value ??= {};
            for (const [field, n] of Object.entries(delta)) {
              if (['__proto__', 'constructor', 'prototype'].includes(field))
                throw new Error('Invalid counter');
              value[field] = (value[field] ?? 0) + n;
            }
          } else value = (value ?? 0) + delta;
          try {
            await commit([[key, value]]);
            return value;
          } catch (e) {
            if (e.status !== 409 || attempt >= 5) throw e;
          }
        }
      });
    },
  };
  return api;
}
