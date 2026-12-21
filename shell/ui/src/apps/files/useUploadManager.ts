import { t, type Language } from '../../lib/i18n'
export interface UploadItem {
  id: string
  name: string
  size: number
  pct: number
  state: 'up' | 'ok' | 'bad'
  reason?: string
  file?: File
  dir: string
}

export function splitExt(filename: string): { stem: string; ext: string } {
  const dot = filename.lastIndexOf('.')
  if (dot <= 0) return { stem: filename, ext: '' }
  return { stem: filename.slice(0, dot), ext: filename.slice(dot) }
}

import { useCallback, useState } from 'react'
import { fsApi } from '../../lib/api'
import type { FsEntry } from '../../lib/types'

interface Props {
  cwdRef: React.MutableRefObject<string>
  loadDir: (dir: string, pushHist?: boolean) => Promise<void>
  lang: Language
  items: FsEntry[]
  MAX_UPLOAD_BYTES: number
}
export function useUploadManager({ cwdRef, loadDir, lang, items, MAX_UPLOAD_BYTES }: Props) {
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [uploadFold, setUploadFold] = useState(false)
  const uploadOne = useCallback(
    async (item: UploadItem) => {
      if (!item.file) return
      setUploads((prev) => prev.map((u) => (u.id === item.id ? { ...u, state: 'up', pct: 35 } : u)))
      try {
        const target = item.dir === '/' ? `/${item.name}` : `${item.dir}/${item.name}`
        await fsApi.writeBytes(target, item.file, { operationId: item.id, overwrite: false, dedupeName: true })
        setUploads((prev) => prev.map((u) => (u.id === item.id ? { ...u, state: 'ok', pct: 100 } : u)))
        if (cwdRef.current === item.dir) {
          void loadDir(item.dir)
        }
      } catch {
        setUploads((prev) =>
          prev.map((u) => (u.id === item.id ? { ...u, state: 'bad', pct: 0, reason: t(lang, 'uiUploadFailed') } : u)),
        )
      }
    },
    [lang, loadDir],
  )

  const handleUploadFiles = useCallback(
    async (fileList: FileList | File[] | null) => {
      if (!fileList || !fileList.length) return
      const files = Array.from(fileList)
      const targetDir = cwdRef.current === 'recent' ? '/' : cwdRef.current
      setUploadFold(false)
      // 按实际目标目录预取重名集合，并把本批次已分配文件名实时加入，彻底避免同批覆盖
      let existingNames: Set<string>
      if (cwdRef.current === targetDir) {
        existingNames = new Set(items.map((it) => it.name.toLowerCase()))
      } else {
        try {
          const listing = await fsApi.list(targetDir)
          existingNames = new Set((listing.items || []).map((it) => it.name.toLowerCase()))
        } catch {
          existingNames = new Set()
        }
      }
      const allocName = (rawName: string) => {
        const clean = rawName.replace(/[\\/]/g, '_').trim() || 'file'
        if (!existingNames.has(clean.toLowerCase())) {
          existingNames.add(clean.toLowerCase())
          return clean
        }
        const { stem, ext } = splitExt(clean)
        let i = 2
        while (existingNames.has(`${stem} (${i})${ext}`.toLowerCase())) i += 1
        const chosen = `${stem} (${i})${ext}`
        existingNames.add(chosen.toLowerCase())
        return chosen
      }
      const nextItems: UploadItem[] = files.map((f) => {
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const name = allocName(f.name)
        if (f.size > MAX_UPLOAD_BYTES) {
          return {
            id,
            name,
            size: f.size,
            pct: 0,
            state: 'bad',
            reason: t(lang, 'uiExceeds50MBLimit'),
            dir: targetDir,
          }
        }
        return { id, name, size: f.size, pct: 10, state: 'up', file: f, dir: targetDir }
      })
      setUploads((prev) => [...prev, ...nextItems])
      nextItems.filter((u) => u.state === 'up').forEach((u) => void uploadOne(u))
    },
    [lang, items, uploadOne],
  )
  const busyUploads = uploads.filter((u) => u.state === 'up').length
  const failedUploads = uploads.filter((u) => u.state === 'bad').length
  return { handleUploadFiles, uploads, busyUploads, failedUploads, setUploadFold, uploadFold, setUploads, uploadOne }
}
