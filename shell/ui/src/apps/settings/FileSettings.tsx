import { t, type Language } from '../../lib/i18n'
import { Glyph } from '../../kit/UiKit'

export default function FileSettings({ lang, openFiles }: { lang: Language; openFiles: () => void }) {
  return (
    <div className="set-box">
      <button className="set-row" onClick={openFiles}>
        <b>{t(lang, 'uiOpenFiles')}</b>
        <Glyph name="chev" />
      </button>
    </div>
  )
}
