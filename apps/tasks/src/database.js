import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    envelopes: '#v #rev epoch #epochAt #at device',
    groups: '',
    lists: 'name icon #slot #order #createdAt #updatedAt',
    tasks: 'title listId notes due dueTime #reminder #priority !done #completedAt recurringOf #order #createdAt #updatedAt',
    archive: 'title listId notes due dueTime #reminder #priority !done #completedAt recurringOf #order #createdAt #updatedAt',
    subtasks: 'title !done',
    deleted: '#at #deletedAt',
  },
  children: {
    'envelopes.data': 'groups',
    'groups.lists': 'lists',
    'groups.tasks': 'tasks',
    'groups.deleted': 'deleted',
    'tasks.subtasks': 'subtasks',
    'archive.subtasks': 'subtasks',
  },
  resolve: key => key.startsWith('tasks:log:') ? 'archive' : 'envelopes',
  preference: key => key.includes(':settings:'),
};

export const database = openSpace(model);
