import { afterEach, expect, test, vi } from 'vitest';
import { Workbook } from '../src/core/workbook.js';
import { TOOL_NAMES } from '../src/core/aitools.js';
import { registerWandeskApp } from '../src/lib/wandesk-app.js';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const wb = new Workbook();
  let app;
  let active = wb.sheets[0].id;
  const fs = {};
  const saveToCloud = vi.fn(path => ({ path }));
  vi.stubGlobal('window', { wandesk: { app: { expose: factory => { app = factory(fs); } } } });
  registerWandeskApp(wb, {
    sheetId: () => active,
    showSheet: id => { active = id; },
    saveToCloud,
  });
  return { app, wb, fs, saveToCloud };
}

test('directory and search cover every native tool', () => {
  const { app } = setup();
  const directory = app.commands();
  expect(directory.groups.map(g => g.group)).toEqual(['file', 'edit', 'sheet', 'cells', 'format', 'table', 'chart', 'view']);
  expect(directory.total).toBe(TOOL_NAMES.size + 4);
  expect(app.commands('*').commands).toEqual(app.commands('all').commands);
  for (const name of TOOL_NAMES) expect(app.commands(name).commands.some(c => c.summary.endsWith('(' + name + ')'))).toBe(true);
  expect(new Set(app.commands(' Chart, view ').commands.map(c => c.group))).toEqual(new Set(['chart', 'view']));
  expect(app.commands('NEW_NAME').commands.map(c => c.id)).toEqual(['sheet.manage', 'sheet.manage_name']);
  expect(app.commands('pixels').count).toBeGreaterThan(0);
});

test('commands and legacy tools share workbook history and stop at stack boundaries', async () => {
  const { app, wb } = setup();
  expect(app.wb).toBe(wb);
  await app.tool('write_cells', { start_cell: 'A1', values: [[30]] });
  await app.exec('cells.fill_formula', { range: 'B1', formula: '=A1+12' });
  const read = async () => (await app.exec('cells.read', { range: 'B1' })).content;
  expect(await read()).toContain('42');
  expect(await app.undo(5)).toMatchObject({ undone: 2, canUndo: false, canRedo: true });
  expect(await read()).not.toContain('42');
  expect(await app.exec('file.overview')).toMatchObject({ canUndo: false, canRedo: true });
  expect(await app.redo()).toMatchObject({ redone: 1, canRedo: true });
  expect(await app.exec('edit.redo')).toMatchObject({ redone: 1, canRedo: false });
  expect(await read()).toContain('42');
});

test('sheet targeting and cloud save use the exposed environment', async () => {
  const { app, fs, saveToCloud } = setup();
  await app.exec('sheet.manage', { action: 'add', sheet: 'Data' });
  await app.exec('sheet.manage', { action: 'rename', sheet: 'Data', new_name: 'Sales' });
  await app.exec('sheet.manage', { action: 'activate', sheet: 'Sales' });
  expect(app.overview().activeSheet).toBe('Sales');
  expect(await app.exec('file.save', { path: 'Sales.xlsx' })).toEqual({ ok: true, id: 'file.save', path: 'Sales.xlsx' });
  expect(saveToCloud).toHaveBeenCalledWith('Sales.xlsx', fs);
});

test('errors explain how to recover without changing the workbook', async () => {
  const { app } = setup();
  await expect(app.exec('unknown')).rejects.toThrow(/app.commands/);
  await expect(app.undo(0)).rejects.toThrow(/positive integer/);
  await expect(app.exec('cells.write')).rejects.toThrow(/start_cell, values/);
  await expect(app.exec('sheet.manage', { action: 'rename', sheet: 'Sheet1' })).rejects.toThrow(/new_name/);
  await expect(app.exec('sheet.manage', { action: 'delete' })).rejects.toThrow(/sheet name/);
  await expect(app.exec('view.freeze_panes')).rejects.toThrow(/rows or columns/);
  await expect(app.exec('cells.fill_formula', { range: 'A1', formula: 'oops' })).rejects.toThrow(/start with =/);
  expect((await app.tool('read_range', {})).ok).toBe(false);
  expect(app.overview().canUndo).toBe(false);
});
