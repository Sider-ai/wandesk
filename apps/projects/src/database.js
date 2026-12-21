import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    projects: 'name color !sample #createdAt',
    trash: 'name color #deletedAt',
    templates: 'name #createdAt',
    boards: 'name color #createdAt #updatedAt',
    tasks: 'title columnId description due dueDate #order !done #createdAt #updatedAt #deletedAt',
    columns: 'name title #order #wipLimit',
    labels: 'name color',
    attachments: 'name path type #size',
    comments: 'text #createdAt',
    checklist: 'title !done',
  },
  children: {
    'boards.tasks': 'tasks',
    'boards.columns': 'columns',
    'boards.labels': 'labels',
    'tasks.attachments': 'attachments',
    'tasks.comments': 'comments',
    'tasks.checklist': 'checklist',
  },
  resolve: key => key.split(':')[1],
  preference: key => key.includes(':settings:') || key.includes(':views:'),
};

export const database = openSpace(model);
