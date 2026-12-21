let pending: { token: string; id: string; expires: number } | null = null

export function startFileDrag(transfer: DataTransfer, id: string) {
  const token = crypto.randomUUID()
  pending = { token, id, expires: Date.now() + 120000 }
  transfer.effectAllowed = 'copy'
  transfer.setData('application/x-wandesk-file', token)
}

export function consumeFileDrag(token: unknown) {
  if (!pending || pending.token !== token || Date.now() >= pending.expires) throw new Error('File selection expired')
  const { id } = pending
  pending = null
  return id
}
