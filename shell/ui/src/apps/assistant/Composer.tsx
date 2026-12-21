import { useEffect, useRef, useState } from 'react'
import { t as translate, type Language } from '../../lib/i18n'
import type { WindowAssistantContext } from './model'
import type { DesktopMessages } from '../../lib/i18n'
import type { assistantLabels } from './labels'
import { fsApi, servicesApi } from '../../lib/api'
import { compressImageForUpload } from '../../lib/compressImage'
import { updateDraft, type Submission } from './draft'
import AppIcon from '../../kit/AppIcon'
import FileIcon from '../../kit/FileIcon'
import { Glyph } from '../../kit/UiKit'


interface Props {
  showScrollBtn: boolean
  t: ReturnType<typeof assistantLabels>
  scrollToBottom: () => void
  windowContext: WindowAssistantContext | undefined
  attachedPaths: string[]
  setAttachedPaths: (change: (files: string[]) => string[]) => void
  queue: { request_id: string; text: string; files: string[] }[]
  msg: DesktopMessages
  queueListRef: React.RefObject<HTMLDivElement>
  queueDropSlot: number | null
  queueDraggingId: string
  onQueueDown: (event: React.PointerEvent<HTMLElement>, itemId: string, index: number) => void
  onQueueMove: (event: React.PointerEvent<HTMLElement>) => void
  onQueueUp: () => void
  resetQueueDrag: () => void
  queueDrag: React.MutableRefObject<{
    id: string
    from: number
    startY: number
    moved: boolean
    slot: number | null
  } | null>
  lang: Language
  status: string
  interruptWithQueued: (q: { request_id: string; text: string; files: string[] }) => Promise<void>
  removeQueued: (q: { request_id: string; text: string; files: string[] }, edit: boolean) => Promise<void>
  submitPrompt: (textOverride?: string, retry?: Submission) => Promise<void>
  setUploads: React.Dispatch<React.SetStateAction<Record<string, number>>>
  draftKey: string
  activeIdRef: React.MutableRefObject<string | null>
  activeId: string | null
  setError: React.Dispatch<React.SetStateAction<string>>
  textareaRef: React.RefObject<HTMLTextAreaElement>
  input: string
  setInput: (text: string) => void
  composingRef: React.MutableRefObject<boolean>
  setFilePickerOpen: React.Dispatch<React.SetStateAction<boolean>>
  runId: string | null
  ACTIVE_STATES: Set<string>
  stopRun: () => Promise<void>
  uploading: boolean
  pending: Submission | undefined
  busy: boolean
}
export function Composer({
  showScrollBtn,
  t,
  scrollToBottom,
  windowContext,
  attachedPaths,
  setAttachedPaths,
  queue,
  msg,
  queueListRef,
  queueDropSlot,
  queueDraggingId,
  onQueueDown,
  onQueueMove,
  onQueueUp,
  resetQueueDrag,
  queueDrag,
  lang,
  status,
  interruptWithQueued,
  removeQueued,
  submitPrompt,
  setUploads,
  draftKey,
  activeIdRef,
  activeId,
  setError,
  textareaRef,
  input,
  setInput,
  composingRef,
  setFilePickerOpen,
  runId,
  ACTIVE_STATES,
  stopRun,
  uploading,
  pending,
  busy,
}: Props) {
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const attachWrapRef = useRef<HTMLDivElement>(null)
  const localFileInputRef = useRef<HTMLInputElement>(null)
  const [model, setModel] = useState("BYOK")
  useEffect(() => {
    const refresh = () => { void servicesApi.getLlm().then(p => setModel(p.model || "BYOK")).catch(() => {}) }
    refresh()
    window.addEventListener("wandesk-model", refresh)
    return () => window.removeEventListener("wandesk-model", refresh)
  }, [])
  useEffect(() => {
    if (!attachMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (attachWrapRef.current && !attachWrapRef.current.contains(e.target as Node)) setAttachMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [attachMenuOpen])

  const uploadLocalFiles = async (files: File[]) => {
    if (!files.length) return
    setUploads((n) => ({ ...n, [draftKey]: (n[draftKey] || 0) + 1 }))
    try {
      for (const rawFile of files) {
        const file = await compressImageForUpload(rawFile)
        const entry = await fsApi.writeBytes('/' + (file.name || 'image.webp'), file, { dedupeName: true })
        updateDraft(draftKey, (d) => ({ ...d, files: d.files.includes(entry.path) ? d.files : [...d.files, entry.path] }))
      }
    } catch {
      if (activeIdRef.current === activeId) setError(msg.asAttachError)
    } finally {
      setUploads((n) => ({ ...n, [draftKey]: Math.max(0, (n[draftKey] || 1) - 1) }))
    }
  }

  return (
    <>
      <div className="ai-composer-wrap">
        {showScrollBtn && (
          <button
            type="button"
            className="ai-scroll-btn"
            aria-label={t.scrollBottom}
            title={t.scrollBottom}
            onClick={scrollToBottom}
          >
            <Glyph name="arrowDown" size={16} />
          </button>
        )}
        {windowContext && (
          <div className="as-ctx-chip" title={windowContext.filePath || windowContext.appName}>
            <AppIcon id={windowContext.appId} size={16} />
            <span>
              {windowContext.appName}
              {windowContext.filePath ? ` · ${windowContext.filePath.split('/').pop()}` : ''}
            </span>
          </div>
        )}

        {attachedPaths.length > 0 && (
          <div className="ai-attached-row">
            {attachedPaths.map((p) => {
              const name = p.split('/').pop() || p
              return (
                <span key={p} className="ai-attached-chip" title={p}>
                  <FileIcon path={p} size={16} />
                  <span>{name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachedPaths((prev) => prev.filter((x) => x !== p))}
                    aria-label={translate(lang, 'uiRemove')}
                  >
                    <Glyph name="x" size={12} />
                  </button>
                </span>
              )
            })}
          </div>
        )}

        {queue.length > 0 && (
          <div className="ai-send-queue" aria-label={`${msg.asQueued} (${queue.length})`}>
            <div className="ai-send-queue-list" ref={queueListRef}>
              {queue.map((q, index) => {
                const preview = q.text.trim().replace(/\s+/g, ' ')
                const before = queueDropSlot === index && queueDraggingId !== q.request_id
                const after =
                  queueDropSlot === queue.length && index === queue.length - 1 && queueDraggingId !== q.request_id
                return (
                  <div
                    key={q.request_id}
                    className={[
                      'ai-queue-item',
                      queueDraggingId === q.request_id ? 'dragging' : '',
                      before ? 'drop-before' : '',
                      after ? 'drop-after' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onPointerDown={(e) => onQueueDown(e, q.request_id, index)}
                    onPointerMove={onQueueMove}
                    onPointerUp={onQueueUp}
                    onPointerCancel={resetQueueDrag}
                    onLostPointerCapture={() => {
                      if (queueDrag.current) resetQueueDrag()
                    }}
                  >
                    <span className="ai-queue-grip" title={translate(lang, 'uiDragToReorder')}>
                      <Glyph name="grip" size={14} />
                    </span>
                    <div className="ai-queue-body">
                      <span className="ai-queue-text">{preview || translate(lang, 'uiAttachment')}</span>
                      {q.files.length > 0 && (
                        <span className="ai-queue-pill">
                          {q.files.length} {translate(lang, 'uiFiles')}
                        </span>
                      )}
                    </div>
                    <div
                      className="ai-queue-ops"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="ai-queue-icon-btn"
                        title={translate(lang, 'uiInterruptAndSendNow')}
                        aria-label={translate(lang, 'uiInterruptAndSend')}
                        disabled={status === 'stopping'}
                        onClick={() => void interruptWithQueued(q)}
                      >
                        <Glyph name="bolt" size={13} />
                      </button>
                      <button
                        type="button"
                        className="ai-queue-icon-btn"
                        title={translate(lang, 'uiEditInInput')}
                        aria-label={translate(lang, 'uiEdit')}
                        onClick={() => void removeQueued(q, true)}
                      >
                        <Glyph name="pen" size={13} />
                      </button>
                      <button
                        type="button"
                        className="ai-queue-icon-btn is-danger"
                        title={translate(lang, 'uiRemove')}
                        aria-label={translate(lang, 'uiRemove')}
                        onClick={() => void removeQueued(q, false)}
                      >
                        <Glyph name="trash" size={13} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <form
          className="ai-composer-box"
          onSubmit={(e) => {
            e.preventDefault()
            submitPrompt()
          }}
        >
          <textarea
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files)
              if (!files.length) return
              e.preventDefault()
              void uploadLocalFiles(files)
            }}
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={() => {
              composingRef.current = false
            }}
            onKeyDown={(e) => {
              if (composingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submitPrompt()
              }
            }}
            placeholder={
              windowContext
                ? translate(lang, 'uiAskTheAssistantToWorkIn', { v0: windowContext.appName })
                : t.placeholder
            }
            rows={1}
            maxLength={100000}
          />
          <div className="ai-composer-bar">
            <div className="ai-composer-tools">
              <div className="ai-attach-wrap" ref={attachWrapRef}>
                <button
                  type="button"
                  className="ai-bar-btn"
                  title={t.attachFile}
                  aria-expanded={attachMenuOpen}
                  onClick={() => setAttachMenuOpen((v) => !v)}
                >
                  <Glyph name="clip" size={16} />
                </button>
                {attachMenuOpen && (
                  <div className="ai-attach-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false)
                        localFileInputRef.current?.click()
                      }}
                    >
                      <Glyph name="upload" size={14} />
                      <span>{translate(lang, 'uiUploadFromDevice')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false)
                        setFilePickerOpen(true)
                      }}
                    >
                      <Glyph name="folder" size={14} />
                      <span>{translate(lang, 'uiPickFromCloud')}</span>
                    </button>
                  </div>
                )}
                <input
                  ref={localFileInputRef}
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    const picked = Array.from(e.target.files || [])
                    e.target.value = ''
                    void uploadLocalFiles(picked)
                  }}
                />
              </div>
            </div>
            <div className="ai-composer-actions">
              <span className="ai-model-byok" title={model}>{model}</span>
              {runId && ACTIVE_STATES.has(status) && (
                <button type="button" className="ai-send stop" title={t.stop} aria-label={t.stop} onClick={stopRun}>
                  <Glyph name="stop" size={14} />
                </button>
              )}
              {(!(runId && ACTIVE_STATES.has(status)) ||
                (!uploading && !pending && (!!input.trim() || attachedPaths.length > 0))) && (
                <button
                  type="submit"
                  className="ai-send"
                  title={busy ? msg.asQueue : t.send}
                  aria-label={busy ? msg.asQueue : t.send}
                  disabled={uploading || !!pending || (!input.trim() && !attachedPaths.length)}
                >
                  <Glyph name="send" size={15} sw={2.1} />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </>
  )
}
