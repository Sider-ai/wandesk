import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    contacts: 'firstName lastName nickname company jobTitle birthday notes photoPath !favorite #createdAt #updatedAt',
    emails: 'label value',
    phones: 'label value',
    addresses: 'label country street street2 city state postalCode poBox',
    urls: 'label value',
  },
  children: {
    'contacts.emails': 'emails',
    'contacts.phones': 'phones',
    'contacts.addresses': 'addresses',
    'contacts.urls': 'urls',
  },
  resolve: () => 'contacts',
  preference: () => false,
};

export const database = openSpace(model);
