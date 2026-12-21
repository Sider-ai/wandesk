import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    pages: 'title parent order kind !row #created createdBy #updated updatedBy #trashed trashedBy !locked',
  },
  resolve: () => 'pages',
  preference: () => false,
};

export const database = openSpace(model);
