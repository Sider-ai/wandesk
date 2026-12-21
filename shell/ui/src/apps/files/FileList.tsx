import { t } from '../../lib/i18n'
import { fsApi } from '../../lib/api'
import { startFileDrag } from '../../os/FileDrag'
import type { DesktopMessages, Language } from '../../lib/i18n'
import type { FsEntry } from '../../lib/types'
import FileIcon from '../../kit/FileIcon'
import { fmtFileSize, fmtSmartTime, Glyph } from '../../kit/UiKit'

interface Props {
  setSelectedPaths: React.Dispatch<React.SetStateAction<Set<string>>>
  loading: boolean
  loadFailed: boolean
  loadDir: (dir: string, pushHist?: boolean) => Promise<void>
  cwd: string
  visibleItems: FsEntry[]
  search: string
  m: DesktopMessages
  mode: 'open' | 'save' | 'browse'
  fileInputRef: React.RefObject<HTMLInputElement>
  lang: Language
  showToast: (text: string, actionLabel?: string, onAction?: () => void) => void
  viewMode: 'list' | 'grid'
  setSortAsc: React.Dispatch<React.SetStateAction<boolean>>
  sortBy: 'name' | 'mtime' | 'size'
  sortAsc: boolean
  setSortBy: React.Dispatch<React.SetStateAction<'name' | 'mtime' | 'size'>>
  selectedPaths: Set<string>
  matchesAccept: (entry: FsEntry) => boolean
  handleRowSelect: (e: React.MouseEvent, entry: FsEntry, idx: number) => void
  handleActivate: (entry: FsEntry) => void
  openEntryMenu: (anchor: HTMLElement | { clientX: number; clientY: number }, entry: FsEntry) => void
  displayName: (entryPath: string, fallbackName: string) => string
}
export function FileList({
  setSelectedPaths,
  loading,
  loadFailed,
  loadDir,
  cwd,
  visibleItems,
  search,
  m,
  mode,
  fileInputRef,
  lang,
  showToast,
  viewMode,
  setSortAsc,
  sortBy,
  sortAsc,
  setSortBy,
  selectedPaths,
  matchesAccept,
  handleRowSelect,
  handleActivate,
  openEntryMenu,
  displayName,
}: Props) {
  return (
    <>
      <div className="fm-content" onClick={() => setSelectedPaths(new Set())}>
        {loading ? (
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="sk" style={{ height: 38 }} />
            ))}
          </div>
        ) : loadFailed ? (
          <div className="empty">
            <div className="dot">
              <Glyph name="alert" size={22} />
            </div>
            <b>{t(lang, 'uiFailedToLoadFiles')}</b>
            <button type="button" className="btn pri" onClick={() => void loadDir(cwd)}>
              {t(lang, 'uiRetry')}
            </button>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="empty">
            <div className="dot">
              <Glyph name={cwd === 'trash' ? 'trash' : search ? 'search' : 'folder'} size={22} />
            </div>
            <b>{cwd === 'trash' ? t(lang, 'uiTrashIsEmpty') : search ? t(lang, 'uiNoMatchingFiles') : m.emptyFolder}</b>
            {mode === 'browse' && !search && cwd !== 'recent' && cwd !== 'trash' && (
              <button type="button" className="btn pri" onClick={() => fileInputRef.current?.click()}>
                {m.upload}
              </button>
            )}
          </div>
        ) : cwd === 'trash' ? (
          <div className="fm-trash-wrap">
            <div className="fm-trash-note">{t(lang, 'uiItemsInTrashArePermanentlyRemovedAfter30')}</div>
            <div className="fm-trash-list">
              {visibleItems.map((it) => {
                const dirPath = it.path.slice(0, it.path.lastIndexOf('/')) || '/'
                return (
                  <div key={it.id || it.path} className="fm-trash-row">
                    <FileIcon path={it.path} isDir={it.is_dir} size={26} />
                    <div className="fm-trash-info">
                      <b>{it.name}</b>
                      <small>
                        {t(lang, 'uiFrom', { v0: dirPath })} · {fmtSmartTime(it.mtime, lang)}
                      </small>
                    </div>
                    <div className="fm-trash-acts">
                      <button
                        type="button"
                        className="btn"
                        onClick={async () => {
                          try {
                            const restored = await fsApi.restoreTrash(it.id)
                            showToast(t(lang, 'uiRestoredTo', { v0: restored.path }))
                            void loadDir('trash')
                          } catch (e) {
                            showToast((e as Error).message || t(lang, 'uiRestoreFailed'))
                          }
                        }}
                      >
                        {t(lang, 'uiRestore')}
                      </button>
                      <button
                        type="button"
                        className="btn danger"
                        onClick={async () => {
                          try {
                            await fsApi.purgeTrash(it.id)
                            showToast(t(lang, 'uiDeletedPermanently'))
                            void loadDir('trash')
                          } catch (e) {
                            showToast((e as Error).message || t(lang, 'uiDeleteFailed'))
                          }
                        }}
                      >
                        {t(lang, 'uiDelete3')}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ) : viewMode === 'list' ? (
          <>
            <div className="fm-table-head">
              <button
                type="button"
                onClick={() => {
                  setSortAsc(sortBy === 'name' ? !sortAsc : true)
                  setSortBy('name')
                }}
              >
                <span>{t(lang, 'uiName')}</span>
              </button>
              <button
                type="button"
                className="col-hide"
                onClick={() => {
                  setSortAsc(sortBy === 'mtime' ? !sortAsc : false)
                  setSortBy('mtime')
                }}
              >
                <span>{t(lang, 'uiModified')}</span>
              </button>
              <button
                type="button"
                className="col-hide r"
                onClick={() => {
                  setSortAsc(sortBy === 'size' ? !sortAsc : false)
                  setSortBy('size')
                }}
              >
                <span>{t(lang, 'uiSize')}</span>
              </button>
              <span />
            </div>

            {visibleItems.map((entry, idx) => {
              const isSel = selectedPaths.has(entry.path)
              const allowed = matchesAccept(entry)
              return (
                <div
                  key={entry.path}
                  draggable={mode === 'browse' && !entry.is_dir}
                  onDragStart={(event) => startFileDrag(event.dataTransfer, entry.id)}
                  className={`fm-row-v2 ${isSel ? 'sel' : ''} ${!allowed ? 'dim' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleRowSelect(e, entry, idx)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    handleActivate(entry)
                  }}
                  onContextMenu={(e) => {
                    if (mode !== 'browse') return
                    e.preventDefault()
                    e.stopPropagation()
                    setSelectedPaths(new Set([entry.path]))
                    openEntryMenu({ clientX: e.clientX, clientY: e.clientY }, entry)
                  }}
                >
                  <div className="fm-row-name-cell">
                    <FileIcon path={entry.path} isDir={entry.is_dir} size={26} />
                    <b>{displayName(entry.path, entry.name)}</b>
                  </div>
                  <span className="fm-row-time">{fmtSmartTime(entry.mtime, lang)}</span>
                  <span className="fm-row-sz">{entry.is_dir ? '—' : fmtFileSize(entry.size)}</span>
                  {mode === 'browse' ? (
                    <button
                      type="button"
                      className="ico fm-row-more"
                      aria-label={t(lang, 'uiMore')}
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedPaths(new Set([entry.path]))
                        openEntryMenu(e.currentTarget, entry)
                      }}
                    >
                      <Glyph name="more" size={16} />
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              )
            })}
          </>
        ) : (
          <div className="fm-grid">
            {visibleItems.map((entry, idx) => {
              const isSel = selectedPaths.has(entry.path)
              const allowed = matchesAccept(entry)
              return (
                <div
                  key={entry.path}
                  draggable={mode === 'browse' && !entry.is_dir}
                  onDragStart={(event) => startFileDrag(event.dataTransfer, entry.id)}
                  className={`fm-card ${isSel ? 'sel' : ''} ${!allowed ? 'dim' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleRowSelect(e, entry, idx)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    handleActivate(entry)
                  }}
                  onContextMenu={(e) => {
                    if (mode !== 'browse') return
                    e.preventDefault()
                    e.stopPropagation()
                    setSelectedPaths(new Set([entry.path]))
                    openEntryMenu({ clientX: e.clientX, clientY: e.clientY }, entry)
                  }}
                >
                  <FileIcon path={entry.path} isDir={entry.is_dir} size={46} />
                  <b>{displayName(entry.path, entry.name)}</b>
                  <small>{entry.is_dir ? '' : fmtFileSize(entry.size)}</small>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}
