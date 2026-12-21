import { t, type Language } from '../../lib/i18n'
import type { UploadItem } from './useUploadManager'
import FileIcon from '../../kit/FileIcon'
import { fmtFileSize, Glyph } from '../../kit/UiKit'

interface Props {
  uploads: UploadItem[]
  busyUploads: number
  lang: Language
  failedUploads: number
  setUploadFold: React.Dispatch<React.SetStateAction<boolean>>
  uploadFold: boolean
  setUploads: React.Dispatch<React.SetStateAction<UploadItem[]>>
  uploadOne: (item: UploadItem) => Promise<void>
}
export function UploadProgress({
  uploads,
  busyUploads,
  lang,
  failedUploads,
  setUploadFold,
  uploadFold,
  setUploads,
  uploadOne,
}: Props) {
  return (
    <>
      {uploads.length > 0 && (
        <div className="fm-up" role="status">
          <header>
            <span>
              {busyUploads > 0
                ? t(lang, 'uiUploading', { v0: busyUploads })
                : failedUploads > 0
                  ? t(lang, 'uiFailed2', { v0: failedUploads })
                  : t(lang, 'uiUploaded', { v0: uploads.length })}
            </span>
            <span className="sp" />
            <button type="button" className="ico" onClick={() => setUploadFold((v) => !v)}>
              <Glyph name={uploadFold ? 'arrowUp' : 'chevd'} size={15} />
            </button>
            {busyUploads === 0 && (
              <button type="button" className="ico" onClick={() => setUploads([])}>
                <Glyph name="x" size={15} />
              </button>
            )}
          </header>
          {!uploadFold && (
            <ul>
              {uploads.map((u) => (
                <li key={u.id} className={u.state === 'bad' ? 'bad' : ''}>
                  <FileIcon path={u.name} size={24} />
                  <div>
                    <b>{u.name}</b>
                    {u.state === 'up' ? (
                      <div className="track">
                        <i style={{ width: `${u.pct}%` }} />
                      </div>
                    ) : (
                      <small>{u.state === 'bad' ? u.reason : fmtFileSize(u.size)}</small>
                    )}
                  </div>
                  {u.state === 'ok' ? (
                    <span style={{ color: 'var(--ok)', display: 'grid' }}>
                      <Glyph name="tick" size={15} sw={2.2} />
                    </span>
                  ) : u.state === 'bad' && u.file ? (
                    <button
                      type="button"
                      className="btn"
                      style={{ height: 26, padding: '0 9px' }}
                      onClick={() => void uploadOne(u)}
                    >
                      {t(lang, 'uiRetry')}
                    </button>
                  ) : u.state === 'up' ? (
                    <small>{u.pct}%</small>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  )
}
