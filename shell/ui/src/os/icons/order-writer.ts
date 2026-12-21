import type { IconOrders } from '../../lib/types'

type Form = keyof IconOrders

export function createOrderWriter(
  save: (form: Form, next: string[], previous: string[]) => Promise<unknown>,
  preview: (form: Form, order: string[] | undefined) => void,
  commit: (form: Form, order: string[]) => void,
) {
  const pending: Partial<Record<Form, Promise<string[]>>> = {}
  let revision = 0

  return {
    get revision() { return revision },
    async move(form: Form, next: string[], previous: string[]) {
      // Keep the latest drop visible while earlier saves supply the server's expected order.
      preview(form, next)
      const prior = pending[form]
      const write = (async () => {
        const confirmed = prior ? await prior : previous
        await save(form, next, confirmed)
        revision++
        commit(form, next)
        return next
      })()
      pending[form] = write
      try {
        await write
      } finally {
        if (pending[form] === write) {
          delete pending[form]
          preview(form, undefined)
        }
      }
    },
  }
}
