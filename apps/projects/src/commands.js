import { createCommandRegistry } from '../shared/command-registry.js';
import { PROJECT_TABS, projectHash, taskHash } from './lib/routes.js';

function required(value, label) {
  if (!value) throw Error('Missing or invalid ' + label);
  return value;
}

function column(doc, key) {
  return required(doc.columns.find(c => c.id === key) || doc.columns.find(c => c.name === key), 'column');
}

function taskFields(patch) {
  if (!patch || ['id', 'columnId', 'order', '__proto__'].some(key => Object.hasOwn(patch, key))) {
    throw Error('Provide task fields only. Use task.move for position.');
  }
  return patch;
}

export function createCommands(app) {
  const { store } = app;
  const overview = () => ({ projects: app.listProjects(), dirty: store.dirty, pendingUploads: store.pendingUploads });
  const saveToCloud = async () => {
    const failed = (await app.flush()).find(r => r.status === 'rejected');
    if (failed) throw failed.reason;
    return { dirty: store.dirty, pendingUploads: store.pendingUploads };
  };
  const project = { projectId: 'string' };
  const task = { taskId: 'string' };
  const col = { columnId: 'ID or name' };
  const registry = createCommandRegistry(add => {
    function board(id, summary, args, run) {
      add(id, summary, { ...project, ...args }, async args => {
        const entry = required(store.projectEntry(args.projectId), 'project');
        const doc = await store.loadProject(entry.id);
        return run(doc, args, entry);
      });
    }
    add('project.overview', 'List projects and pending writes', {}, overview);
    add('project.list', 'List projects including archived ones', {}, () => ({ projects: app.listProjects() }));
    add('project.create', 'Create a board with three columns', { name: 'string', color: 'hex?' },
      ({ name, color }) => app.createProject({ name: required(name?.trim(), 'name'), color }));
    board('project.get', 'Load board, tasks and metadata', {}, (doc, args, entry) => ({ project: entry, board: doc }));
    board('project.update', 'Edit project name or color', { name: 'string?', color: 'hex?' }, async (doc, { name, color }) => {
      await store.updateProjectMeta(doc.id, { name: name == null ? doc.name : required(name.trim(), 'name'), color: color ?? doc.color });
      return { project: store.projectEntry(doc.id) };
    });
    board('project.archive', 'Archive or unarchive project', { archived: 'boolean?' },
      async (doc, { archived = true }) => { await store.setProjectArchived(doc.id, archived); });
    add('project.delete', 'Move project to trash', project,
      async ({ projectId }) => ({ project: required(await store.deleteProject(projectId), 'project') }));
    add('project.restore', 'Restore deleted project', project,
      async ({ projectId }) => ({ project: required(await store.restoreProject(projectId), 'deleted project') }));
    add('project.save', 'Flush pending changes and report queued uploads', {}, saveToCloud);

    board('board.addColumn', 'Append column', { name: 'string' },
      (doc, { name }) => ({ column: store.addColumn(doc.id, required(name?.trim(), 'name')) }));
    board('board.updateColumn', 'Edit column name or completion status', { ...col, name: 'string?', done: 'boolean?' },
      (doc, { columnId, name, done }) => {
        const c = column(doc, columnId);
        store.updateColumn(doc.id, c.id, { name: name == null ? c.name : required(name.trim(), 'name'), done: done ?? c.done });
        return { column: c };
      });
    board('board.moveColumn', 'Reorder column', { ...col, toIndex: 'zero-based integer' }, (doc, { columnId, toIndex }) => {
      if (!Number.isInteger(toIndex)) throw Error('Invalid index');
      store.moveColumn(doc.id, column(doc, columnId).id, toIndex);
      return { columns: doc.columns };
    });
    board('board.deleteColumn', 'Delete column and move tasks to first remaining column', col,
      (doc, { columnId }) => ({ removed: required(store.deleteColumn(doc.id, column(doc, columnId).id), 'removable column') }));

    board('task.add', 'Append task to a column', { columnId: 'ID or name?', patch: 'Task fields including title' },
      (doc, { columnId = doc.columns[0].id, patch }) => ({
        task: app.addTask(doc.id, column(doc, columnId).id, taskFields(patch)),
      }));
    board('task.get', 'Read active task', task,
      (doc, { taskId }) => ({ task: required(doc.tasks.find(t => t.id === taskId), 'task') }));
    board('task.update', 'Merge task fields', { ...task, patch: 'Partial<Task>' },
      (doc, { taskId, patch }) => ({ task: required(app.updateTask(doc.id, taskId, taskFields(patch)), 'task') }));
    board('task.move', 'Move or reorder task', { ...task, toColumnId: 'ID or name', toIndex: 'zero-based integer?' },
      (doc, { taskId, toColumnId, toIndex = doc.tasks.length }) => {
        if (!Number.isInteger(toIndex)) throw Error('Invalid index');
        return { task: required(app.moveTask(doc.id, taskId, column(doc, toColumnId).id, toIndex), 'task') };
      });
    board('task.delete', 'Move task to trash', task,
      (doc, { taskId }) => ({ task: required(app.deleteTask(doc.id, taskId), 'task') }));
    board('task.restore', 'Restore trashed task', task,
      (doc, { taskId }) => ({ task: required(store.restoreTask(doc.id, taskId), 'trashed task') }));
    board('view.open', 'Open a tab or task sheet', { tab: PROJECT_TABS.join('|') + '?', taskId: 'string?' },
      (doc, { tab = 'board', taskId }) => {
        if (!PROJECT_TABS.includes(tab)) throw Error('Invalid tab');
        if (taskId) required(doc.tasks.some(t => t.id === taskId), 'task');
        location.hash = taskId ? taskHash(doc.id, taskId, tab) : projectHash(doc.id, tab);
        return { hash: location.hash };
      });
    add('export.backup', 'Export board data without attachment files', { projectIds: 'string[]?' },
      async ({ projectIds }) => ({ data: await store.exportAll(projectIds) }));
  });
  return { overview, saveToCloud, ...registry };
}
