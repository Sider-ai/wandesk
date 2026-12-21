import { openSpace } from '../shared/space.js';

export const model = {
  tables: {
    events: 'title description location #start #end !allDay color !ooo !declined #createdAt #updatedAt',
    tasks: 'title notes #due !allDay !done color #createdAt #updatedAt',
    guests: 'name email status',
    recurrence: 'freq #interval #count #until',
    exdates: '',
  },
  children: {
    'events.guests': 'guests',
    'events.recurrence': 'recurrence',
    'events.exdates': 'exdates',
  },
  resolve: key => key.startsWith('cal:evt:') ? 'events' : 'tasks',
  preference: key => key === 'cal:settings',
};

export const database = openSpace(model);
