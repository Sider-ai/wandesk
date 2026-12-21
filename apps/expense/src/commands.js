import { createCommandRegistry } from '../shared/command-registry.js';
import { REPORT_STATUSES, isEditable, reportTotals } from './lib/reports.js';
import { totalsByCurrency } from './lib/money.js';
import { isValidISO } from './lib/dates.js';

const views = 'home expenses reports reconcile settings'.split(' ');
const byId = { id: 'string' };

export function createAppApi(store) {
  const api = {
    store,
    overview: async () => {
      await store.loadAll();
      const expenses = store.allExpenses();
      return {
        currency: store.settings.baseCurrency || 'USD',
        categories: store.categories,
        expenseCount: expenses.length,
        reportCount: store.reports.length,
        expenses: expenses.slice(0, 50),
        reports: store.reports.slice(0, 30),
      };
    },
    listCategories: () => store.categories,
    addCategory: (data) => store.addCategory(data),
    listExpenses: async () => { await store.loadAll(); return store.allExpenses(); },
    addExpense: (data) => store.addExpense(data),
    updateExpense: (id, patch) => store.updateExpense(id, patch),
    deleteExpense: (id) => store.deleteExpense(id),
    listReports: () => store.reports,
    createReport: (data) => store.createReport(data),
    updateReport: (id, patch) => store.updateReport(id, patch),
    transitionReport: (id, to) => store.transitionReport(id, to),
    setReport: (expenseIds, reportId) => store.setReport(expenseIds, reportId),
  };
  const registry = createCommandRegistry((add) => {
    add('project.overview', 'Inspect the current workspace', {}, api.overview);
    add('view.open', 'Open an application page', { page: views.join('|') }, ({ page }) => {
      if (!views.includes(page)) throw new Error('Unknown page');
      location.hash = '#/' + (page === 'home' ? '' : page);
      return { page };
    });
    function report(id) {
      const record = store.report(id);
      if (!record) throw new Error('Unknown report');
      return record;
    }
    function checkDraft(id) {
      if (id != null && !isEditable(report(id))) throw new Error('Only draft reports are editable');
    }
    async function expense(id) {
      if (!store.getExpense(id)) await store.loadAll();
      const record = store.getExpense(id);
      if (!record) throw new Error('Unknown expense');
      return record;
    }
    function checkFields(data) {
      if ('id' in data || 'reportId' in data) throw new Error('Use report.assign for membership and omit record IDs');
      if ('date' in data && !isValidISO(data.date)) throw new Error('Invalid expense date');
      if (data.categoryId && !store.category(data.categoryId)) throw new Error('Unknown category');
      if ('amount' in data && !Number.isFinite(data.amount)) throw new Error('Invalid amount');
    }
    add('category.list', 'List expense categories', {}, () => ({ categories: api.listCategories() }));
    add('category.add', 'Create an expense category', { name: 'string', icon: 'string?', slot: 'number?' }, async data => {
      if (!data.name?.trim()) throw new Error('Missing category name');
      return { category: await api.addCategory(data) };
    });
    add('category.update', 'Edit a category', { ...byId, patch: 'partial category' }, async ({ id, patch }) => {
      if (!store.category(id)) throw new Error('Unknown category');
      await store.updateCategory(id, patch);
      return { category: store.category(id) };
    });
    add('category.delete', 'Remove category and uncategorize its expenses', byId, async ({ id }) => {
      if (!store.category(id)) throw new Error('Unknown category');
      await store.deleteCategory(id);
      return { categoryId: id };
    });
    add('expense.list', 'List expenses across all months', { reportId: 'string|null?', categoryId: 'string?' }, async ({ reportId, categoryId }) => ({
      expenses: (await api.listExpenses()).filter(e => (reportId === undefined || e.reportId === reportId) && (!categoryId || e.categoryId === categoryId)),
    }));
    add('expense.get', 'Read one expense', byId, async ({ id }) => ({ expense: await expense(id) }));
    add('expense.add', 'Record an expense', { amount: 'number', merchant: 'string?', date: 'YYYY-MM-DD?', currency: 'string?', categoryId: 'string?', paymentMethod: 'string?', notes: 'string?', tax: 'number?' }, async data => {
      checkFields(data);
      if (!('amount' in data)) throw new Error('Missing amount');
      return { expense: await api.addExpense(data) };
    });
    add('expense.update', 'Edit an expense', { ...byId, patch: 'partial expense' }, async ({ id, patch }) => {
      checkDraft((await expense(id)).reportId);
      checkFields(patch);
      return { expense: await api.updateExpense(id, patch) };
    });
    add('expense.delete', 'Delete an expense', byId, async ({ id }) => {
      checkDraft((await expense(id)).reportId);
      await api.deleteExpense(id);
      return { expenseId: id };
    });
    add('expense.totals', 'Sum expenses by currency', {}, async () => ({
      byCurrency: Object.fromEntries(totalsByCurrency(await api.listExpenses())),
    }));
    add('report.list', 'List expense reports', {}, () => ({ reports: api.listReports() }));
    add('report.create', 'Create a draft report', { title: 'string?', notes: 'string?' }, async data => ({ report: await api.createReport(data) }));
    add('report.update', 'Edit draft title or notes', { ...byId, patch: '{title?,notes?}' }, async ({ id, patch }) => {
      checkDraft(id);
      report(id);
      if (Object.keys(patch).some(k => !['title', 'notes'].includes(k))) throw new Error('Only title and notes may be edited');
      return { report: await api.updateReport(id, patch) };
    });
    add('report.assign', 'Assign expenses to a draft or detach with null', { expenseIds: 'string[]', reportId: 'string|null' }, async ({ expenseIds, reportId }) => {
      if (!Array.isArray(expenseIds) || !expenseIds.length || reportId === undefined) throw new Error('Missing expenses or reportId');
      checkDraft(reportId);
      await store.loadAll();
      for (const id of expenseIds) checkDraft((await expense(id)).reportId);
      await api.setReport(expenseIds, reportId);
      return { expenseIds, reportId };
    });
    add('report.transition', 'Submit, withdraw, approve or reimburse', { ...byId, to: REPORT_STATUSES.join('|') },
      async ({ id, to }) => ({ report: await api.transitionReport(id, to) }));
    add('report.totals', 'Report totals, receipts and reconciliation counts', byId, async ({ id }) => {
      const totals = reportTotals(report(id), await api.listExpenses());
      return { ...totals, byCurrency: Object.fromEntries(totals.byCurrency) };
    });
    add('report.delete', 'Delete a draft and detach its expenses', byId, async ({ id }) => {
      report(id);
      checkDraft(id);
      await store.deleteReport(id);
      return { reportId: id };
    });
  });
  return { ...api, ...registry };
}
