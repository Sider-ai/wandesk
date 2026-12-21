import { t, type Language } from '../../lib/i18n'
import type { DesktopMessages } from '../../lib/i18n'
import { Glyph } from '../../kit/UiKit'

interface Props {
  cwd: string
  loadDir: (dir: string, pushHist?: boolean) => Promise<void>
  lang: Language
  m: DesktopMessages
  SYSTEM_FOLDERS: { path: string; name: string; key: keyof DesktopMessages }[]
  mode: 'open' | 'save' | 'browse'
}
export function FileTree({ cwd, loadDir, lang, m, SYSTEM_FOLDERS, mode }: Props) {
  return (
    <>
      <aside className="fm-side">
        <button type="button" className={cwd === 'recent' ? 'on' : ''} onClick={() => void loadDir('recent', true)}>
          <Glyph name="clock" size={15} />
          <span>{t(lang, 'uiRecent')}</span>
        </button>
        <button type="button" className={cwd === '/' ? 'on' : ''} onClick={() => void loadDir('/', true)}>
          <Glyph name="folder" size={15} />
          <span>{m.allFiles}</span>
        </button>
        <hr />
        {SYSTEM_FOLDERS.map((f) => (
          <button
            key={f.path}
            type="button"
            className={cwd === f.path ? 'on' : ''}
            onClick={() => void loadDir(f.path, true)}
          >
            <Glyph name="folder" size={15} />
            <span>{m[f.key]}</span>
          </button>
        ))}
        {mode === 'browse' && (
          <>
            <hr />
            <button type="button" className={cwd === 'trash' ? 'on' : ''} onClick={() => void loadDir('trash', true)}>
              <Glyph name="trash" size={15} />
              <span>{t(lang, 'uiTrash')}</span>
            </button>
          </>
        )}
      </aside>
    </>
  )
}
