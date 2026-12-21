import { TOOLS } from './core/aitools.js';

// Keep argument names, choices and nested schemas in sync with the native tools.
const groups = {
  file: { workbook_info: 'get_workbook_info' },
  edit: { find: 'find', replace: 'find_replace', copy: 'copy_range', move: 'move_range' },
  sheet: {
    details: 'get_sheet_details', manage: 'manage_sheet', manage_name: 'manage_name',
    insert_rows: 'insert_rows', insert_columns: 'insert_columns', delete_rows: 'delete_rows', delete_columns: 'delete_columns',
  },
  cells: {
    read: 'read_range', write: 'write_cells', fill_formula: 'fill_formula', clear: 'clear_range',
    calculate: 'calculate', merge: 'merge_cells', set_link: 'set_link', add_note: 'add_note',
    add_dropdown: 'add_dropdown', add_validation: 'add_validation', remove_validation: 'remove_validation',
    split_text: 'split_text_to_columns', goal_seek: 'goal_seek', solve: 'solve',
  },
  format: {
    cells: 'format_cells', column_width: 'set_column_width', row_height: 'set_row_height',
    add_conditional_format: 'add_conditional_format', remove_conditional_format: 'remove_conditional_format',
  },
  table: {
    create: 'create_table', pivot: 'create_pivot_table', sort: 'sort_range', filter: 'filter_range',
    remove_duplicates: 'remove_duplicates',
  },
  chart: { create: 'create_chart', update: 'update_chart', delete: 'delete_chart', sparklines: 'add_sparklines' },
  view: { select: 'select_range', freeze_panes: 'freeze_panes', set_hidden: 'set_hidden' },
};

function describe(schema) {
  if (schema.type === 'array') return `array of ${describe(schema.items)}`;
  if (schema.type === 'object') return JSON.stringify(schema);
  return (schema.enum || [schema.type].flat()).join(' | ');
}

function toolCommand(ctx, id, name) {
  const { description, parameters } = TOOLS.find(t => t.function.name === name).function;
  const { properties, required } = parameters;
  const args = {};
  for (const [key, schema] of Object.entries(properties)) {
    const mandatory = required.includes(key) || (name === 'manage_sheet' && key === 'sheet');
    args[key] = `${describe(schema)}${mandatory ? ' (required)' : '?'} — ${schema.description || ''}`;
  }
  if (name === 'manage_sheet') args.new_name = 'string (required for rename only)';
  return {
    id, args, summary: `${description} (${name})`,
    async run(input) {
      // Empty replacement text and empty notes intentionally erase text.
      const missing = required.filter(key => input[key] == null ||
        (typeof input[key] === 'string' && !input[key].trim() && !['text', 'replace'].includes(key)));
      if (missing.length) throw new Error(`Missing required arguments: ${missing.join(', ')}.`);
      if (name === 'manage_sheet') {
        if (typeof input.sheet !== 'string' || !input.sheet.trim() ||
            (input.action === 'rename' && (typeof input.new_name !== 'string' || !input.new_name.trim()))) {
          throw new Error('Provide an explicit sheet name. To rename use { action: "rename", sheet: "Sheet1", new_name: "Sales" }.');
        }
        if (input.action !== 'rename' && input.new_name !== undefined) throw new Error('Use sheet for the name when adding. Only rename accepts new_name.');
      }
      if (name === 'freeze_panes') {
        if (input.rows === undefined && input.columns === undefined) throw new Error('Provide rows or columns. Use 0 to unfreeze.');
        for (const key of ['rows', 'columns']) {
          if (input[key] !== undefined && (!Number.isInteger(input[key]) || input[key] < 0)) throw new Error(`${key} must be a nonnegative integer.`);
        }
      }
      for (const [key, value] of Object.entries(input)) {
        const schema = properties[key];
        if (schema.enum && !schema.enum.includes(value)) throw new Error(`Choose ${key} from ${schema.enum.join(', ')}.`);
        // Pixel sizes and individual row numbers also accept numbers.
        if (Number.isFinite(value) && ((name === 'set_column_width' && key === 'width') ||
            (name === 'set_row_height' && ['rows', 'height'].includes(key)))) continue;
        const type = Array.isArray(value) ? 'array' : typeof value;
        const valid = schema.type === 'integer' ? Number.isSafeInteger(value) : [schema.type].flat().includes(type);
        if (!valid || (type === 'number' && !Number.isFinite(value))) throw new Error(`${key} must be ${describe(schema)}.`);
      }
      // The native runner validates addresses, dimensions, and tool-specific combinations.
      return ctx.tool(name, input);
    },
  };
}

export function createSpreadsheetCommands(ctx) {
  const history = (action, countKey) => ({
    id: `edit.${action}`, summary: `${action} one or more workbook edits.`,
    args: { steps: 'positive integer (default 1)' },
    async run({ steps = 1 }) {
      if (!Number.isSafeInteger(steps) || steps < 1) throw new Error('steps must be a positive integer, e.g. { steps: 2 }.');
      const count = await ctx[action](steps);
      const { canUndo, canRedo } = ctx.overview();
      return { [countKey]: count, canUndo, canRedo };
    },
  });
  const custom = {
    file: [
      { id: 'file.overview', summary: 'Get workbook status, sheets and undo/redo availability (get_overview).', args: {}, run: ctx.overview },
      {
        id: 'file.save', summary: 'Save the XLSX to cloud storage (saveToCloud, save_cloud).',
        args: { path: 'optional cloud path or filename', name: 'optional filename instead of path' },
        run({ path, name }) {
          if (path !== undefined && name !== undefined) throw new Error('Pass either path or name.');
          const target = path === undefined ? name : path;
          if (target !== undefined && (typeof target !== 'string' || !target.trim())) throw new Error('Provide a filename or cloud path, e.g. "Sales.xlsx".');
          return ctx.saveToCloud(target);
        },
      },
    ],
    edit: [history('undo', 'undone'), history('redo', 'redone')],
  };
  const defs = Object.entries(groups).flatMap(([group, actions]) => [
    ...(custom[group] || []),
    ...Object.entries(actions).map(([action, name]) => toolCommand(ctx, `${group}.${action}`, name)),
  ].map(def => ({ group, ...def })));
  const byId = new Map(defs.map(def => [def.id, def]));

  function commands(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q) return {
      total: defs.length,
      groups: Object.keys(groups).map(group => {
        const ids = defs.filter(d => d.group === group).map(d => d.id);
        return { group, count: ids.length, commands: ids };
      }),
      hint: 'Call app.commands("all"), app.commands("cells,format") or app.commands("<keyword>"), then app.exec(id, args).',
    };
    const requested = q.split(',').map(s => s.trim());
    const list = defs.filter(d => {
      if (q === 'all' || q === '*') return true;
      if (requested.length > 1 || Object.hasOwn(groups, q)) return requested.includes(d.group);
      return [d.id, d.group, d.summary, ...Object.keys(d.args)].some(s => s.toLowerCase().includes(q));
    });
    return { query: q, count: list.length, commands: list.map(({ id, group, summary, args }) => ({ id, group, summary, args: { ...args } })) };
  }

  async function exec(id, args = {}) {
    const cmd = byId.get(id);
    if (!cmd) throw new Error(`Unknown command "${id}". Available groups: ${Object.keys(groups).join(', ')}. Search with app.commands("<keyword>").`);
    try {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Pass arguments as an object.');
      for (const key of Object.keys(args)) {
        if (!Object.hasOwn(cmd.args, key)) throw new Error(`Unknown argument "${key}". Expected: ${Object.keys(cmd.args).join(', ') || 'no arguments'}.`);
      }
      const result = await cmd.run(args);
      if (result?.ok === false) throw new Error(result.content || 'Command failed.');
      return { ok: true, id, ...result };
    } catch (error) {
      throw new Error(`${id}: ${error.message} See app.commands("${id}") for arguments.`, { cause: error });
    }
  }

  return { commands, exec, defs };
}
