import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    categories: 'name color icon',
    months: '',
    expenses: 'date merchant #amount currency categoryId paymentMethod notes #tax receiptPath receiptMime receiptName reportId !reconciled #reconciledAt statementLineId #createdAt',
    reports: 'name title status #createdAt #submittedAt',
    statements: 'date description #amount currency expenseId',
    items: 'name description #amount #qty #price',
  },
  children: {
    'expenses.items': 'items',
  },
  resolve: key => key.startsWith('month:') ? 'expenses' : key.split(':')[1],
  preference: key => key.includes(':settings:'),
};

export const database = openSpace(model);
