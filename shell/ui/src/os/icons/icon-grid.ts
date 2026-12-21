export interface Grid {
  form: 'desktop' | 'mobile'
  cols: number
  rows: number
}

export type Cells = Record<string, [number, number]>

export function orderedIcons(visible: string[], saved: string[]): string[] {
  const remaining = new Set(visible)
  const ordered = saved.filter(id => remaining.delete(id))
  return [...ordered, ...remaining]
}

export function iconCells(order: string[], grid: Grid): Cells {
  const cells: Cells = Object.create(null)
  order.forEach((id, index) => {
    cells[id] = grid.form === 'mobile'
      ? [index % grid.cols, Math.floor(index / grid.cols)]
      : [Math.floor(index / grid.rows), index % grid.rows]
  })
  return cells
}

export function moveIcon(order: string[], id: string, [col, row]: [number, number], grid: Grid) {
  const from = order.indexOf(id)
  const slot = grid.form === 'mobile'
    ? row * grid.cols + Math.min(col, grid.cols - 1)
    : col * grid.rows + Math.min(row, grid.rows - 1)
  const to = Math.max(0, Math.min(slot, order.length - 1))
  if (from < 0 || from === to) return order
  const next = [...order]
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}
