import { normalizeEvent } from './js/store.js';
import { createMeetings } from './js/meetings.js';
import { EVENT_COLORS, isValidColor } from './js/colors.js';
import { parseICS, toICS } from './js/ics.js';

const views = 'day|4day|week|month|year|agenda';
const date = 'ISO date/time or epoch milliseconds';
const color = EVENT_COLORS.map((c) => c.key).join('|') + '?';

function time(value) {
  const day = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value);
  const ms = new Date(day ? value + 'T00:00:00' : value).getTime();
  if (
    !['number', 'string'].includes(typeof value) ||
    !Number.isFinite(ms) ||
    (day && new Date(value).toISOString().slice(0, 10) !== value)
  ) {
    throw new Error('Use an ISO date like 2026-12-14T10:00:00 or epoch milliseconds.');
  }
  return ms;
}

export function createCalendarCommands(store, ui) {
  const defs = [];
  function add(id, summary, args, run) {
    defs.push({ id, group: id.split('.')[0], summary, args, run });
  }

  const range = { from: date + '?', to: date + '?', includeHidden: 'boolean?', query: 'string?' };
  const target = { id: 'text' };
  const base = { title: 'text?', color, allDay: 'boolean?' };
  const fields = {
    ...base,
    start: date + '?',
    end: date + '?',
    location: 'string?',
    description: 'string?',
    reminders: 'array of minutes?',
    recurrence: '{freq: daily/weekly/monthly/yearly, interval?, byWeekday?, count?, until?} or null?',
    guests: 'array of {email, name?, status?}?',
    organizer: '{email, name} or null?',
    meeting: '{url, code?} or null?',
    ooo: 'boolean?',
    declined: 'boolean?',
  };
  const taskFields = { ...base, due: date + '?', notes: 'string?', done: 'boolean?' };

  function event(id) {
    const item = store.getEvent(id);
    if (!item) throw new Error('Unknown event id. Use event.list with from and to for occurrences.');
    return item;
  }
  function task(id) {
    const item = store.getTask(id);
    if (!item) throw new Error('Unknown task id. Use task.list.');
    return item;
  }
  function list(kind, args) {
    let items;
    if ((args.from === undefined) !== (args.to === undefined))
      throw new Error('Supply both from and to, or omit both.');
    if (args.from !== undefined) {
      const from = time(args.from),
        to = time(args.to);
      if (to <= from) throw new Error('Supply both from and to, with to after from.');
      items = kind === 'event' ? store.getEventsInRange(from, to, args) : store.getTasksInRange(from, to, args);
    } else items = kind === 'event' ? store.getAllEvents() : store.getAllTasks();
    if (args.query)
      items = items.filter((x) =>
        [x.title, x.notes, x.description, x.location].some((v) =>
          v?.toLowerCase().includes(args.query.toLowerCase()),
        ),
      );
    if (args.done !== undefined) items = items.filter((x) => x.done === args.done);
    return { [kind + 's']: items, count: items.length };
  }
  function dates(data, prev = {}) {
    for (const key of ['start', 'end', 'due']) if (data[key] !== undefined) data[key] = time(data[key]);
    if ((data.end ?? prev.end) <= (data.start ?? prev.start))
      throw new Error('end must follow start. Supply both when moving an event.');
    if (data.reminders?.some((v) => !Number.isInteger(v) || v < 0))
      throw new Error('Use non-negative whole minutes for reminders.');
    if (data.guests?.some((g) => typeof g?.email !== 'string' || !g.email.includes('@')))
      throw new Error('Each guest needs an email address.');
    if (data.meeting != null && !/^https?:\/\//i.test(data.meeting.url))
      throw new Error('Use a meeting from event.meeting_link or supply an HTTPS url.');
    if (data.recurrence != null) {
      if (!['daily', 'weekly', 'monthly', 'yearly'].includes(data.recurrence.freq))
        throw new Error('Use daily, weekly, monthly or yearly recurrence.freq.');
      if (data.recurrence.until != null) data.recurrence.until = time(data.recurrence.until);
    }
    return data;
  }

  add(
    'event.list',
    'List masters or expand a [from, to) range. Search titles, locations and descriptions.',
    { ...range, includeHolidays: 'boolean?' },
    (a) => list('event', a),
  );
  for (const [kind, lookup] of [
    ['event', event],
    ['task', task],
  ]) {
    add(kind + '.open', 'Navigate to the date and open the details dialog.', target, ({ id }) => {
      ui.openAtItem(lookup(id));
      return { opened: id };
    });
  }
  add('event.get', 'Read one event or occurrence.', target, ({ id }) => ({ event: event(id) }));
  add(
    'event.create',
    'Create an event. End defaults to one hour later for timed events.',
    { ...fields, title: 'text', start: date },
    async (a) => ({ event: await store.saveEvent(dates(a)) }),
  );
  add(
    'event.update',
    'Patch a master or one occurrence. Use future for this and following occurrences.',
    { ...target, ...fields, future: 'boolean?' },
    async ({ id, future, ...patch }) => {
      const prev = event(id);
      if (!Object.keys(patch).length) throw new Error('Supply changes such as title or start and end.');
      dates(patch, prev);
      if (prev.seriesId) {
        if (future && ('ooo' in patch || 'declined' in patch))
          throw new Error('Change the away or declined flag on the master.');
        if (future && ('start' in patch || 'end' in patch)) {
          patch.start ??= prev.start;
          patch.end ??= prev.end;
        }
        if (!future && ['recurrence', 'guests', 'organizer', 'meeting', 'ooo', 'declined'].some((k) => k in patch))
          throw new Error('Change these fields on the series master.');
        const update = future ? store.updateFuture : store.updateOccurrence;
        const result = await update(prev.seriesId, prev.recurrenceId, patch);
        if (!result) throw new Error('Occurrence unavailable. Refresh event.list.');
        return { event: future ? result.event : event(id) };
      }
      if (future) throw new Error('Use an occurrence id from a date range.');
      const next = normalizeEvent({ ...prev, ...patch });
      if (
        prev.recurrence &&
        (next.start !== prev.start ||
          next.end !== prev.end ||
          next.allDay !== prev.allDay ||
          JSON.stringify(next.recurrence) !== JSON.stringify(prev.recurrence))
      ) {
        // Exceptions refer to the old schedule and cannot follow a new rule.
        patch.overrides = {};
        patch.exdates = [];
      }
      return { event: await store.saveEvent({ id, ...patch }) };
    },
  );
  add(
    'event.delete',
    'Delete a master, single occurrence or this and future occurrences.',
    { ...target, future: 'boolean?' },
    async ({ id, future }) => {
      const item = event(id);
      if (item.seriesId)
        await (future ? store.deleteFuture : store.deleteOccurrence)(item.seriesId, item.recurrenceId);
      else if (future) throw new Error('Use an occurrence id from a date range.');
      else await store.deleteEvent(id);
      return { deleted: id };
    },
  );
  add('event.meeting_link', 'Generate a meeting link for the meeting field.', {}, () => ({
    meeting: createMeetings().mintLink(),
  }));
  add(
    'event.rsvp',
    'Respond as an invited guest.',
    { ...target, email: 'text', status: 'accepted|tentative|declined|needs-action' },
    async (a) => {
      const saved = await store.rsvpEvent(a.id, a.status, a.email);
      if (!saved) throw new Error('Use the master event id and a guest email listed on it.');
      return { event: saved };
    },
  );
  add('event.out_of_office', 'Decline overlaps for an existing away block.', target, async ({ id }) => {
    const block = event(id);
    if (!block.ooo) throw new Error('Choose an event with ooo set to true.');
    return { declined: (await store.applyOutOfOffice(block)).declined };
  });
  add('event.import', 'Import iCalendar events.', { ics: 'text' }, (a) => {
    const events = parseICS(a.ics);
    if (!events.length) throw new Error('Supply ICS with at least one valid VEVENT.');
    return store.importEvents(events);
  });
  add('event.export', 'Export all events or one id to iCalendar.', { id: 'text?' }, (a) => ({
    ics: toICS(a.id ? [event(a.id)] : store.getAllEvents()),
  }));

  add(
    'task.list',
    'Search tasks by text, completion or [from, to) due range.',
    { ...range, done: 'boolean?' },
    (a) => list('task', a),
  );
  add('task.get', 'Read one calendar task.', target, ({ id }) => ({ task: task(id) }));
  add('task.create', 'Create a task, due now by default.', { ...taskFields, title: 'text' }, async (a) => ({
    task: await store.saveTask(dates(a)),
  }));
  add('task.update', 'Edit a task or reschedule it.', { ...target, ...taskFields }, async (a) => {
    task(a.id);
    if (Object.keys(a).length === 1) throw new Error('Supply changes such as due or notes.');
    return { task: await store.saveTask(dates(a)) };
  });
  add(
    'task.complete',
    'Complete a task or reopen with done false.',
    { ...target, done: 'boolean?' },
    async ({ id, done = true }) => ({ task: await store.saveTask({ id: task(id).id, done }) }),
  );
  add('task.delete', 'Remove a task.', target, async ({ id }) => ({
    deleted: (await store.deleteTask(task(id).id)).id,
  }));

  add('view.overview', 'Read cursor, current view, settings and palette.', {}, () => ({
    ...ui.currentView(),
    settings: store.getSettings(),
    colors: EVENT_COLORS,
  }));
  add('view.show', 'Navigate to a local date or switch view.', { date: date + '?', view: views + '?' }, (a) => {
    const current = ui.currentView();
    ui.showDate(new Date(time(a.date ?? current.date)), a.view || current.view);
    return ui.currentView();
  });
  add(
    'view.navigate',
    'Step by one displayed period or jump to today.',
    { direction: 'previous|next|today' },
    (a) => {
      if (a.direction === 'today') ui.goToday();
      else ui.shiftCursor(a.direction === 'next' ? 1 : -1);
      return ui.currentView();
    },
  );
  add('view.search', 'Open the calendar search panel.', {}, () => {
    ui.openSearch();
  });
  add(
    'view.settings',
    'Change calendar preferences and category filters.',
    {
      theme: 'light|dark|system?',
      defaultView: views + '?',
      hour12: 'boolean?',
      weekStartsOn: '0 or 1?',
      hiddenColors: 'array of palette keys?',
      categoryNames: 'palette key to name map?',
      categoriesCollapsed: 'boolean?',
      secondaryTz: 'string?',
      holidayCountry: 'string?',
      clockChanges: 'boolean?',
    },
    async (a) => {
      if (a.weekStartsOn !== undefined && ![0, 1].includes(a.weekStartsOn))
        throw new Error('Use weekStartsOn 0 or 1.');
      if (a.hiddenColors && !a.hiddenColors.every(isValidColor))
        throw new Error('See view.overview for valid colors.');
      if (a.secondaryTz) new Intl.DateTimeFormat('en', { timeZone: a.secondaryTz });
      return { settings: await store.saveSettings(a) };
    },
  );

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
