import { t, type Language } from '../../lib/i18n'
import { resolveWallpaperArt, wallpaperById, WALLPAPERS, type Wallpaper, type WallpaperId } from '../../os/wallpapers'
import type { ThemeMode } from '../AppHost'

export function Appearance({
  theme,
  setTheme,
  lang,
}: {
  theme: ThemeMode
  setTheme: (v: ThemeMode) => void
  lang: Language
}) {
  return (
    <div className="set-box settings-modes" role="group" aria-label={t(lang, 'uiAppearanceMode')}>
      {(
        [
          ['light', 'uiLight'],
          ['dark', 'uiDark'],
          ['system', 'uiMatchDevice'],
        ] as const
      ).map(([mode, key]) => (
        <button type="button" key={mode} aria-pressed={theme === mode} onClick={() => setTheme(mode)}>
          <i className={'settings-mode ' + mode} aria-hidden="true" />
          {t(lang, key)}
        </button>
      ))}
    </div>
  )
}

function Art({ wall, dark }: { wall: Wallpaper; dark: boolean }) {
  const { art } = resolveWallpaperArt(wall, dark)
  return wall.src ? (
    <img src={wall.src} alt="" loading="lazy" />
  ) : (
    <svg
      viewBox="0 0 1600 1000"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: art }}
    />
  )
}

export function Wallpapers({
  value,
  onChange,
  dark,
  lang,
}: {
  value: WallpaperId
  onChange: (v: WallpaperId) => void
  dark: boolean
  lang: Language
}) {
  const wall = wallpaperById(value)

  return (
    <>
      <figure className="settings-wall-hero">
        <Art wall={wall} dark={dark} />
        <i aria-hidden="true" className="settings-preview-window" />
        <figcaption>{t(lang, wall.name)}</figcaption>
      </figure>
      <div className="settings-walls" role="group" aria-label={t(lang, 'uiChooseWallpaper')}>
        {WALLPAPERS.map((w) => (
          <button key={w.id} type="button" aria-pressed={w.id === value} onClick={() => onChange(w.id)}>
            <i>
              <Art wall={w} dark={dark} />
            </i>
            <span>{t(lang, w.name)}</span>
          </button>
        ))}
      </div>
    </>
  )
}
