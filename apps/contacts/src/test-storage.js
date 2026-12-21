// UI and API tests inject list/set/del failures at the repository boundary.
import { vi } from 'vitest'

vi.mock('./database.js', () => ({
  database: {
    list: (...args) => window.wandesk.kv.list(...args),
    set: (...args) => window.wandesk.kv.set(...args),
    del: (...args) => window.wandesk.kv.del(...args),
  },
}))
