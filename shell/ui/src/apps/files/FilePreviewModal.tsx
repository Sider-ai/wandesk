import { t } from '../../lib/i18n'
import { useEffect, useMemo, useState } from 'react'
import { fsApi } from '../../lib/api'
import type { Language } from '../../lib/i18n'
import type { FsEntry } from '../../lib/types'
import { appName, editorAppForFile, filePreviewKind } from '../catalog'
import FileIcon from '../../kit/FileIcon'
import { fmtFileSize, fmtSmartTime, Glyph } from '../../kit/UiKit'

interface FilePreviewModalProps {
  entry: FsEntry
  siblings?: FsEntry[]
  lang: Language
  onClose: () => void
  onSelectEntry?: (entry: FsEntry) => void
  onOpenInApp?: (appId: string, filePath: string) => void
  onDownload?: (entry: FsEntry) => void
}

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024 // 2 MB cap for text preview

export default function FilePreviewModal({
  entry,
  siblings = [],
  lang,
  onClose,
  onSelectEntry,
  onOpenInApp,
  onDownload,
}: FilePreviewModalProps) {
  const kind = useMemo(() => filePreviewKind(entry.path), [entry.path])
  const editorApp = useMemo(() => editorAppForFile(entry.path), [entry.path])

  const imageSiblings = useMemo(
    () => (kind === 'image' ? siblings.filter((s) => !s.is_dir && filePreviewKind(s.path) === 'image') : []),
    [kind, siblings],
  )
  const siblingIdx = useMemo(() => imageSiblings.findIndex((s) => s.path === entry.path), [imageSiblings, entry.path])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [textContent, setTextContent] = useState<string | null>(null)
  const [jsonFormatted, setJsonFormatted] = useState(false)
  const [copied, setCopied] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)

  useEffect(() => {
    setZoom(1)
    setRotation(0)
    setCopied(false)
    setError(null)
    setTextContent(null)
    setJsonFormatted(false)

    if (kind === 'unknown') {
      setLoading(false)
      setBlobUrl(null)
      return
    }

    let cancelled = false
    let objectUrl: string | null = null
    setLoading(true)

    ;(async () => {
      try {
        if (kind === 'text' || kind === 'json') {
          if (entry.size > MAX_TEXT_PREVIEW_BYTES) {
            setError(t(lang, 'uiFileExceeds2MBPreviewLimitPleaseDownload'))
            setLoading(false)
            return
          }
          const raw = await fsApi.readText(entry.path)
          if (cancelled) return
          if (kind === 'json') {
            try {
              setTextContent(JSON.stringify(JSON.parse(raw), null, 2))
              setJsonFormatted(true)
            } catch {
              setTextContent(raw)
            }
          } else {
            setTextContent(raw)
          }
          setLoading(false)
          return
        }

        if (navigator.onLine && (kind === 'audio' || kind === 'video')) {
          setBlobUrl('/api/desktop/fs/read?' + new URLSearchParams({ path: entry.path, id: entry.id }))
          setLoading(false)
          return
        }
        const { bytes, type } = await fsApi.readBytes(entry.path, entry.id)
        if (cancelled) return
        const blob = new Blob([bytes as BlobPart], { type: type || 'application/octet-stream' })
        objectUrl = URL.createObjectURL(blob)
        setBlobUrl(objectUrl)
        setLoading(false)
      } catch {
        if (!cancelled) {
          setError(t(lang, 'uiCouldNotLoadFilePreview'))
          setLoading(false)
        }
      }
    })()

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [entry.path, entry.size, lang, kind])

  const goPrev = () => {
    if (imageSiblings.length > 1 && siblingIdx >= 0) {
      const prev = imageSiblings[(siblingIdx - 1 + imageSiblings.length) % imageSiblings.length]
      onSelectEntry?.(prev)
    }
  }

  const goNext = () => {
    if (imageSiblings.length > 1 && siblingIdx >= 0) {
      const next = imageSiblings[(siblingIdx + 1) % imageSiblings.length]
      onSelectEntry?.(next)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      } else if (kind === 'image' && e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (kind === 'image' && e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      } else if (kind === 'image' && (e.key === '+' || e.key === '=')) {
        setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))
      } else if (kind === 'image' && e.key === '-') {
        setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))
      } else if (kind === 'image' && e.key === '0') {
        setZoom(1)
        setRotation(0)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const handleCopyText = async () => {
    if (textContent == null) return
    try {
      await navigator.clipboard.writeText(textContent)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="fp-backdrop" role="dialog" aria-modal="true" aria-label={entry.name} onClick={onClose}>
      <div className="fp-modal" onClick={(e) => e.stopPropagation()}>
        <header className="fp-head">
          <div className="fp-title">
            <FileIcon path={entry.path} isDir={entry.is_dir} size={20} />
            <b title={entry.path}>{entry.name}</b>
            <span className="fp-meta">
              {fmtFileSize(entry.size)}
              {jsonFormatted ? ' · JSON' : ''}
            </span>
          </div>

          <div className="fp-actions">
            {kind === 'image' && (
              <div className="fp-zoom-group">
                <button
                  type="button"
                  className="btn fp-btn"
                  title={t(lang, 'uiZoomOut')}
                  onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn fp-btn"
                  title={t(lang, 'uiReset')}
                  onClick={() => {
                    setZoom(1)
                    setRotation(0)
                  }}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  className="btn fp-btn"
                  title={t(lang, 'uiZoomIn')}
                  onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}
                >
                  +
                </button>
                <button
                  type="button"
                  className="btn fp-btn"
                  title={t(lang, 'uiRotate90')}
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                >
                  ↻
                </button>
              </div>
            )}

            {(kind === 'text' || kind === 'json') && textContent != null && (
              <button type="button" className="btn fp-btn" onClick={() => void handleCopyText()}>
                <Glyph name="copy" size={14} />
                <span>{copied ? t(lang, 'uiCopied') : t(lang, 'uiCopy')}</span>
              </button>
            )}

            {editorApp && onOpenInApp && (
              <button
                type="button"
                className="btn pri fp-btn"
                onClick={() => {
                  onOpenInApp(editorApp.id, entry.path)
                  onClose()
                }}
              >
                <Glyph name="ext" size={14} />
                <span>{t(lang, 'uiOpenIn', { v0: appName(editorApp, lang) })}</span>
              </button>
            )}

            {onDownload && (
              <button type="button" className="btn fp-btn" onClick={() => onDownload(entry)}>
                <Glyph name="download" size={14} />
                <span>{t(lang, 'uiDownload')}</span>
              </button>
            )}

            <button type="button" className="ico fp-close" aria-label={t(lang, 'close')} onClick={onClose}>
              <Glyph name="x" size={16} />
            </button>
          </div>
        </header>

        <div className={`fp-body fp-kind-${kind}`}>
          {loading ? (
            <div className="fp-state">{t(lang, 'uiLoadingPreview')}</div>
          ) : error ? (
            <div className="fp-state">
              <p>{error}</p>
              {onDownload && (
                <button type="button" className="btn pri" onClick={() => onDownload(entry)}>
                  <Glyph name="download" size={14} />
                  <span>{t(lang, 'uiDownloadFile')}</span>
                </button>
              )}
            </div>
          ) : kind === 'image' && blobUrl ? (
            <div className="fp-img-stage">
              {imageSiblings.length > 1 && (
                <button type="button" className="fp-nav prev" aria-label={t(lang, 'uiPrevious')} onClick={goPrev}>
                  ‹
                </button>
              )}
              <img
                src={blobUrl}
                alt={entry.name}
                className="fp-img"
                style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
                draggable={false}
              />
              {imageSiblings.length > 1 && (
                <button type="button" className="fp-nav next" aria-label={t(lang, 'uiNext')} onClick={goNext}>
                  ›
                </button>
              )}
            </div>
          ) : (kind === 'text' || kind === 'json') && textContent != null ? (
            <pre className="fp-code">
              <code>{textContent}</code>
            </pre>
          ) : kind === 'audio' && blobUrl ? (
            <div className="fp-media-card">
              <FileIcon path={entry.path} kind="audio" size={56} />
              <b>{entry.name}</b>
              <audio src={blobUrl} controls autoPlay className="fp-audio" />
            </div>
          ) : kind === 'video' && blobUrl ? (
            <video src={blobUrl} controls autoPlay className="fp-video" />
          ) : (
            <div className="fp-media-card">
              <FileIcon path={entry.path} size={56} />
              <b>{entry.name}</b>
              <p className="fp-sub">
                {fmtFileSize(entry.size)} · {fmtSmartTime(entry.mtime, lang)}
              </p>
              <p className="fp-sub">{t(lang, 'uiPreviewIsNotAvailableForThisFileType')}</p>
              {onDownload && (
                <button type="button" className="btn pri" onClick={() => onDownload(entry)}>
                  <Glyph name="download" size={14} />
                  <span>{t(lang, 'uiDownload2')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
