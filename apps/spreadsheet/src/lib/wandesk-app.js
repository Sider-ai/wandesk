import { createSpreadsheetCommands } from '../commands.js';
import { runTool } from '../core/aitools.js';

export function registerWandeskApp(wb, env) {
  let aiSheet = null;
  const withSheet = (sheetId) => Object.assign(Object.create(env), { sheetId });
  const aiEnv = withSheet(() => (aiSheet != null && wb.sheet(aiSheet) ? aiSheet : env.sheetId()));
  const runPinned = async (name, args, control) => {
    const live = env.sheetId();
    let pinned = null;
    const toolEnv = withSheet(() => pinned ?? (env.sheetId() !== live ? env.sheetId() : aiEnv.sheetId()));
    toolEnv.stopped = () => !!control?.stopped?.();
    toolEnv.waiting = (note) => control?.waiting?.(note);
    const pending = runTool(wb, name, args, toolEnv);
    if (typeof pending?.then === 'function') pinned = toolEnv.sheetId();
    const result = await pending;
    if (
      pinned == null &&
      (env.sheetId() !== live ||
        (result.ok && (name === 'select_range' || (name === 'manage_sheet' && args?.action === 'activate'))))
    )
      aiSheet = env.sheetId();
    return result;
  };

  const overview = () => ({
    name: env.doc?.name || '',
    path: env.doc?.path || null,
    status: env.doc?.status || '',
    canUndo: wb.canUndo(),
    canRedo: wb.canRedo(),
    activeSheet: wb.sheet(aiEnv.sheetId())?.name,
    sheets: wb.sheets.map((s) => ({ id: s.id, name: s.name })),
  });

  // 暴露电子表格活工作簿对象与全部 43 个原生工具给 desktop_app_run
  window.wandesk?.app?.expose?.((fs) => {
    const saveToCloud = async (nameOrPath) => {
      if (typeof env.saveToCloud !== 'function') throw new Error('Cloud save is unavailable.');
      return env.saveToCloud(nameOrPath, fs);
    };
    const app = {
      wb,
      doc: env.doc,
      env,
      aiEnv,
      overview,
      saveToCloud,
      save: saveToCloud,
      async tool(name, args = {}) {
        if (name === 'get_overview') return overview();
        if (name === 'save_cloud') return saveToCloud(args?.path || args?.name);
        const res = await runPinned(name, args, null);
        return {
          ok: res?.ok !== false,
          changed: Boolean(res?.changed),
          content: typeof res?.content === 'string' ? res.content : String(res?.content ?? ''),
        };
      },
    };
    const move = (action, steps) => {
      const count = env.moveHistory ? env.moveHistory(action, steps) : wb[action + 'Steps'](steps);
      aiSheet = env.sheetId();
      return count;
    };
    const { commands, exec } = createSpreadsheetCommands({
      overview, saveToCloud, tool: app.tool,
      undo: steps => move('undo', steps),
      redo: steps => move('redo', steps),
    });
    return {
      ...app, commands, exec,
      undo: steps => exec('edit.undo', { steps }),
      redo: steps => exec('edit.redo', { steps }),
    };
  });
}
