import { isValidISODate, isValidTime } from './lib/dates.js';
import { parseQuickAdd } from './lib/quickparse.js';
import { LIST_ICON_CHOICES } from './lib/store.js';

export function createTasksCommands(store, applyTheme) {
  const defs = [];
  function add(id, summary, args, run) {
    defs.push({ id, group: id.split('.')[0], summary, args, run });
  }
  function task(id) {
    const item = store.taskById(id);
    if (!item) throw new Error('Unknown task id. Use task.list.');
    return item;
  }
  function list(id) {
    const item = store.listById(id);
    if (!item) throw new Error('Unknown list id. Use list.list.');
    return item;
  }
  const target = { id: 'text' };
  const listFields = { name: 'text?', icon: LIST_ICON_CHOICES.join('|') + '?', slot: 'color slot 1..8?' };
  const due = 'YYYY-MM-DD or null';
  const fields = {
    title: 'text?',
    notes: 'string?',
    listId: 'text?',
    due: due + '?',
    dueTime: 'HH:mm or null?',
    reminder: 'minutes before due or null?',
    priority: 'none/low/medium/high or 0..3?',
    tags: 'array of strings?',
    subtasks: 'array of {title, done?, id?}?',
    repeat: '{freq: daily/weekly/monthly/yearly, interval?, weekdays?, day?, mode: due/done} or null?',
  };
  function checkDate(value) {
    if (value !== null && (typeof value !== 'string' || !isValidISODate(value)))
      throw new Error('Use a valid YYYY-MM-DD date or null to clear it.');
  }
  function validate(data, prev) {
    if (data.slot !== undefined && (!Number.isInteger(data.slot) || data.slot < 1 || data.slot > 8))
      throw new Error('Use a color slot from 1 to 8.');
    if (data.listId) list(data.listId);
    if ('due' in data) checkDate(data.due);
    if (data.dueTime != null && !isValidTime(data.dueTime)) throw new Error('Use HH:mm for dueTime.');
    if (data.reminder != null && (!Number.isInteger(data.reminder) || data.reminder < 0 || data.reminder > 40320))
      throw new Error('Use reminder minutes from 0 to 40320.');
    if ((data.dueTime != null || data.reminder != null) && !('due' in data ? data.due : prev?.due))
      throw new Error('Set due before adding a time or reminder.');
    if ('priority' in data) {
      if (typeof data.priority === 'string')
        data.priority = ['none', 'low', 'medium', 'high'].indexOf(data.priority.toLowerCase());
      if (![0, 1, 2, 3].includes(data.priority)) throw new Error('Use priority none, low, medium or high.');
    }
    if (data.repeat != null && !['daily', 'weekly', 'monthly', 'yearly'].includes(data.repeat.freq))
      throw new Error('Use repeat.freq daily, weekly, monthly or yearly.');
    if (
      data.subtasks?.some(
        (s) => typeof s?.title !== 'string' || !s.title.trim() || ('done' in s && typeof s.done !== 'boolean'),
      )
    )
      throw new Error('Each subtask needs a title and optional boolean done.');
    if (data.tags?.some((t) => typeof t !== 'string')) throw new Error('Use an array of tag names.');
    return data;
  }

  add(
    'task.list',
    'Search tasks by title, notes, tag, date, list or completion.',
    { listId: 'text?', done: 'boolean?', query: 'string?', tag: 'text?', due: due + '?' },
    (a) => {
      if (a.listId) list(a.listId);
      if ('due' in a) checkDate(a.due);
      const tasks = store.tasks.filter(
        (t) =>
          (!a.listId || t.listId === a.listId) &&
          (a.done === undefined || t.done === a.done) &&
          (!('due' in a) || t.due === a.due) &&
          (!a.tag || t.tags.includes(a.tag.toLowerCase().replace(/^#/, ''))) &&
          (!a.query ||
            [t.title, t.notes, ...t.tags, ...t.subtasks.map((s) => s.title)].some((v) =>
              v.toLowerCase().includes(a.query.toLowerCase()),
            )),
      );
      return { tasks, count: tasks.length };
    },
  );
  add('task.parse', 'Preview natural language quick add. Pass draft to task.create.', { text: 'text' }, (a) => {
    const { tokens, listId, ...draft } = parseQuickAdd(a.text, {
      lists: store.lists,
      startMonday: store.settings.startMonday,
    });
    if (listId) draft.listId = listId;
    return { draft, tokens };
  });
  add('task.archive', 'Archive old completed tasks using the logbook retention policy.', {}, async () => ({
    archived: await store.archiveOldCompleted(),
  }));
  add('task.tags', 'List tags.', {}, () => ({ tags: store.allTags() }));
  add(
    'task.complete',
    'Complete a task and roll repeats forward. Save undoId to reopen.',
    target,
    async ({ id }) => {
      if (task(id).done) throw new Error('Task is already complete.');
      return { ...(await store.completeTask(id)), task: task(id) };
    },
  );
  add('task.reopen', 'Undo completion using the completed row id (undoId).', target, async ({ id }) => {
    const item = task(id);
    if (!item.done) throw new Error('Choose a completed task.');
    await store.uncompleteTask(id);
    return { task: store.taskById(id) || task(item.recurringOf) };
  });
  add('task.skip', 'Skip a recurring occurrence.', target, async ({ id }) => {
    if (!task(id).repeat) throw new Error('Choose a recurring task.');
    return { due: await store.skipOccurrence(id) };
  });
  add('task.reschedule', 'Batch change due dates on open tasks.', { ids: 'array of task ids', due }, async (a) => {
    if (!a.ids.length) throw new Error('Supply at least one task id.');
    a.ids.forEach(task);
    checkDate(a.due);
    return { previous: await store.rescheduleTasks(a.ids, a.due) };
  });
  add('task.log', 'Load archived completions for a month.', { month: 'YYYY-MM' }, async (a) => {
    if (!isValidISODate(a.month + '-01')) throw new Error('Use a month like 2026-12.');
    return { tasks: await store.loadLog(a.month) };
  });
  add('list.list', 'Read all task lists.', {}, () => ({ lists: store.lists, count: store.lists.length }));
  for (const [kind, get, props, required] of [
    ['task', task, fields, 'title'],
    ['list', list, listFields, 'name'],
  ]) {
    const suffix = kind === 'task' ? 'Task' : 'List';
    add(kind + '.get', 'Read a ' + kind + '.', target, ({ id }) => ({ [kind]: get(id) }));
    add(kind + '.create', 'Create a ' + kind + '.', { ...props, [required]: 'text' }, async (a) => ({
      [kind]: await store['add' + suffix](validate(a)),
    }));
    add(kind + '.update', 'Patch fields on a ' + kind + '.', { ...target, ...props }, async ({ id, ...patch }) => {
      if (!Object.keys(patch).length) throw new Error('Pass at least one changed field alongside id.');
      await store['update' + suffix](id, validate(patch, get(id)));
      return { [kind]: get(id) };
    });
    add(
      kind + '.delete',
      kind === 'task' ? 'Delete one task.' : 'Delete a list, its tasks and published files.',
      target,
      async ({ id }) => {
        get(id);
        await store['delete' + suffix](id);
        return { deleted: id };
      },
    );
    add(
      kind + '.reorder',
      'Move between neighboring items in manual order.',
      { ...target, prevId: 'text?', nextId: 'text?' },
      async ({ id, ...neighbors }) => {
        const item = get(id);
        if (!neighbors.prevId && !neighbors.nextId) throw new Error('Supply prevId or nextId.');
        for (const key of Object.values(neighbors)) {
          if (key === id || get(key).listId !== item.listId)
            throw new Error('Choose another item in the same collection.');
        }
        await store['reorder' + suffix](id, neighbors);
        return { [kind]: get(id) };
      },
    );
  }
  add(
    'list.share',
    'Publish or revoke a shared list link.',
    { ...target, enabled: 'boolean' },
    async ({ id, enabled }) => {
      list(id);
      if (enabled) return { shared: await store.enableShare(id) };
      await store.disableShare(id);
      return { shared: null };
    },
  );

  add('view.overview', 'Read route, preferences, archive months and sync status.', {}, () => ({
    route: location.hash || '#/',
    settings: store.settings,
    months: store.logMonths,
    pending: store.pendingWrites(),
  }));
  add(
    'view.show',
    'Navigate to a screen, list or tag.',
    { view: 'today|upcoming|lists|calendar|logbook|settings|list|tag', listId: 'text?', tag: 'text?' },
    (a) => {
      let path = a.view === 'today' ? '' : a.view;
      if (a.view === 'list') path += '/' + list(a.listId).id;
      if (a.view === 'tag') {
        if (!a.tag) throw new Error('Supply tag.');
        path += '/' + encodeURIComponent(a.tag.replace(/^#/, ''));
      }
      location.hash = '#/' + path;
      return { route: location.hash };
    },
  );
  add(
    'view.settings',
    'Change theme, week start, default list or reminders.',
    {
      theme: 'system|light|dark?',
      startMonday: 'boolean?',
      defaultListId: 'list id or null?',
      reminders: 'boolean?',
    },
    async (a) => {
      if (a.defaultListId != null) list(a.defaultListId);
      await store.updateSettings(a);
      if (a.theme) applyTheme(a.theme);
      return { settings: store.settings };
    },
  );
  add('data.flush', 'Retry queued cloud writes and report pending count.', {}, async () => ({
    pending: await store.flushPending(),
  }));
  add('data.refresh', 'Merge remote updates and sync shares.', {}, async () => {
    const changed = await store.refreshFromCloud({ force: true });
    await store.syncShares();
    return { changed };
  });
  add('data.export', 'Export a Tasks backup or dated open tasks as ICS.', { format: 'json|ics?' }, (a) =>
    a.format === 'ics' ? { ics: store.buildCalendar() } : { data: store.exportAll() },
  );
  add(
    'data.import',
    'Replace all task data with a Tasks backup.',
    { data: 'Tasks export', confirm: 'boolean' },
    async (a) => {
      if (!a.confirm) throw new Error('Set confirm to true to replace all data.');
      await store.importAll(a.data);
      applyTheme(store.settings.theme);
      return { count: store.tasks.length };
    },
  );
  add('data.feed', 'Publish or revoke the calendar subscription URL.', { enabled: 'boolean' }, async (a) => {
    if (a.enabled) return { url: await store.enableCalendarFeed() };
    await store.disableCalendarFeed();
    return { url: null };
  });

  const byId = new Map(defs.map((d) => [d.id, d]));
  const groups = [...new Set(defs.map((d) => d.group))];

  function commands(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q)
      return {
        total: defs.length,
        groups: groups.map((group) => {
          const ids = defs.filter((d) => d.group === group).map((d) => d.id);
          return { group, count: ids.length, commands: ids };
        }),
        hint: 'Call app.commands("all"), app.commands("group,group") or app.commands("<keyword>") for schemas. ? marks optional fields. Then await app.exec(id, args).',
      };
    const names = q
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches =
      q === 'all' || q === '*'
        ? defs
        : names.every((name) => groups.includes(name))
          ? defs.filter((d) => names.includes(d.group))
          : defs.filter((d) => [d.id, d.summary, ...Object.keys(d.args)].some((s) => s.toLowerCase().includes(q)));
    return {
      query: q,
      count: matches.length,
      commands: matches.map(({ id, group, summary, args }) => ({ id, group, summary, args: { ...args } })),
    };
  }

  async function exec(id, args = {}) {
    const cmd = byId.get(id);
    if (!cmd) {
      const suggestions = commands(String(id).split('.')[0])
        .commands?.slice(0, 6)
        .map((d) => d.id);
      throw new Error(
        `Unknown command "${id}". Available groups: ${groups.join(', ')}. Try ${suggestions?.join(', ') || 'app.commands("all")'}.`,
      );
    }
    try {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Pass an argument object.');
      const unexpected = Object.keys(args).filter((k) => !Object.hasOwn(cmd.args, k));
      if (unexpected.length)
        throw new Error(`Unknown fields: ${unexpected.join(', ')}. Check app.commands("${id}").`);
      for (const [key, type] of Object.entries(cmd.args)) {
        const value = args[key];
        if (value === undefined && type.endsWith('?')) continue;
        const kind = type.replace(/\?$/, '');
        if (
          value === undefined ||
          (kind === 'string' && typeof value !== 'string') ||
          (kind === 'text' && (typeof value !== 'string' || !value.trim())) ||
          (kind === 'boolean' && typeof value !== 'boolean') ||
          (kind === 'index' && (!Number.isInteger(value) || value < 0)) ||
          (kind.startsWith('array') && !Array.isArray(value)) ||
          (kind.includes('|') && !kind.split('|').includes(value))
        ) {
          throw new Error(`Expected ${key} (${kind}).`);
        }
      }
      const result = await cmd.run(structuredClone(args));
      return { ok: true, id, ...structuredClone(result) };
    } catch (error) {
      throw new Error(`${id}: ${error.message || error}`, { cause: error });
    }
  }

  return { commands, exec, defs };
}
