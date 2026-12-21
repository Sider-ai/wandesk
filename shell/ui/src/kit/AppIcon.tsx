import type { CSSProperties } from 'react'
import { appById } from '../apps/catalog'

interface AppIconProps {
  id: string
  size?: number
  className?: string
  style?: CSSProperties
}

export default function AppIcon({ id, size = 52, className = '', style }: AppIconProps) {
  const meta = appById(id)
  const ring = id === 'assistant'
  const placeholder = meta && meta.runtime !== 'native' && !meta.iconUrl
  const src = meta?.iconUrl || `/icons/${id}.webp`
  const variant = ring ? 'is-ring' : placeholder ? 'is-custom-placeholder' : ''
  return (
    <span
      className={`ic ${variant} ${className}`.trim()}
      style={{ width: size, height: size, fontSize: size, ...style }}
      aria-hidden="true"
    >
      {ring ? (
        <i className="ring" style={{ '--rw': `${Math.max(2, size / 8)}px` } as CSSProperties} />
      ) : placeholder ? (
        <b>{(meta.name.zh || meta.name.en || id).slice(0, 1).toUpperCase()}</b>
      ) : (
        <img
          src={src.startsWith('/icons/') ? `${src}?v=${import.meta.env.VITE_ICON_HASH}` : src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      )}
    </span>
  )
}
