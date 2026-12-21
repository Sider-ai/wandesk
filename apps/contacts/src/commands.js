import { createCommandRegistry } from '../shared/command-registry.js'
import { validateContact } from './model.js'
import { SORT_KEYS, allTags, filterContacts, sortContacts } from './search.js'
import { contactsToVCard, vCardToContacts } from './vcard.js'

function validated(contact) {
  const { valid, errors } = validateContact(contact)
  if (!valid) throw Error(Object.values(errors).join(' '))
  return contact
}

export function createCommands(app) {
  const { store } = app
  const overview = () => ({ total: store.all.length, selectedId: store.ui.selectedId, tags: allTags(store.all) })
  const target = { contactId: 'string' }
  const filter = { query: 'string?', tag: 'string?', favoritesOnly: 'boolean?', sort: 'first|last|recent|created?' }
  function get(id) {
    const contact = app.getContact(id)
    if (!contact) throw Error('Unknown contact: ' + id)
    return contact
  }
  function list({ sort = 'first', ...options }) {
    if (!SORT_KEYS.includes(sort)) throw Error('Invalid sort')
    return { contacts: sortContacts(filterContacts(app.listContacts(), options), sort) }
  }
  const registry = createCommandRegistry(add => {
    add('contact.overview', 'Count contacts and tags', {}, overview)
    add('contact.list', 'Search and sort contacts', filter, list)
    add('contact.get', 'Read contact details', target, ({ contactId }) => ({ contact: get(contactId) }))
    add('contact.save', 'Create or replace a full contact', { contact: 'Contact' },
      async ({ contact }) => ({ contact: await app.saveContact(validated(contact)) }))
    add('contact.saveMany', 'Batch save full contacts and count failures', { contacts: 'Contact[]' },
      ({ contacts }) => app.saveMany(contacts.map(validated)))
    add('contact.update', 'Merge fields into a contact', { ...target, patch: 'Partial<Contact>' },
      async ({ contactId, patch }) => ({
        contact: await app.saveContact(validated({ ...get(contactId), ...patch, id: contactId })),
      }))
    add('contact.delete', 'Delete one contact', target, async ({ contactId }) => {
      await app.deleteContact(get(contactId).id)
    })
    add('contact.favorite', 'Toggle favorite', target,
      async ({ contactId }) => ({ contact: await store.toggleFavorite(get(contactId).id) }))
    add('tag.list', 'List tags and counts', {}, () => ({ tags: allTags(store.all) }))
    add('tag.rename', 'Rename or merge tag across contacts', { from: 'string', to: 'string' },
      ({ from, to }) => store.renameTag(from, to))
    add('tag.remove', 'Remove tag from all contacts', { tag: 'string' }, ({ tag }) => store.removeTag(tag))
    add('view.filter', 'Set visible list filters', filter, ({ query = '', tag = '', favoritesOnly = false, sort = store.ui.sort }) => {
      const options = { query, tag, favoritesOnly, sort }
      const result = list(options)
      store.setUI(options)
      return result
    })
    add('view.open', 'Select a contact and clear filters', target, ({ contactId }) => {
      const contact = get(contactId)
      store.exitSelectMode()
      store.setUI({ selectedId: contactId, cursorId: contactId, query: '', tag: '', favoritesOnly: false })
      return { contact }
    })
    add('import.vcard', 'Import vCard text', { text: 'string' }, ({ text }) => store.importMany(vCardToContacts(text)))
    add('export.vcard', 'Return vCard 3.0 text for matching contacts', filter,
      args => ({ text: contactsToVCard(list(args).contacts) }))
  })
  return { overview, ...registry }
}
