import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    library: '#v',
    notebooks: 'name color created modified',
    sections: 'name type color !locked created modified',
    pages: 'title #level created modified',
    trash: 'kind deletedAt notebookId sectionId parentId',
  },
  children: {
    'notebooks.sections': 'sections',
    'sections.children': 'sections',
    'sections.pages': 'pages',
  },
  resolve: key => key === 'library.json' ? 'library' : key === 'trash.json' ? 'trash' : 'notebooks',
  preference: () => false,
};

export const database = openSpace(model);
