import { t } from '../../lib/i18n'
import { useEffect, useState } from 'react'
import { kvApi } from '../../lib/api'
import AppIcon from '../../kit/AppIcon'
import { appName } from '../catalog'
import type { Language } from '../../lib/i18n'

export function AppNotes({ lang }: { lang: Language }) {
  const [notes, setNotes] = useState<{ key: string; value: unknown }[] | null>(null)
  const [status, setStatus] = useState('')
  useEffect(() => {
    let active = true
    kvApi
      .list('_assistant', { prefix: 'notes:', values: true })
      .then((res) => {
        if (active)
          setNotes(res.items.filter((item): item is { key: string; value: unknown } => typeof item !== 'string'))
      })
      .catch((err) => {
        if (active) setStatus(err.message)
      })
    return () => {
      active = false
    }
  }, [])
  async function remove(key: string) {
    try {
      await kvApi.del('_assistant', key)
      setNotes((list) => list?.filter((n) => n.key !== key) ?? null)
    } catch (error) {
      setStatus((error as Error).message)
    }
  }
  return (
    <div className="set-box">
      {notes?.map((note) => {
        const id = note.key.slice(6)
        return (
          <div className="set-row" key={note.key}>
            <AppIcon id={id} size={28} />
            <div>
              <b>{appName(id, lang)}</b>
              <small className="settings-note">
                {typeof note.value === 'string' ? note.value : JSON.stringify(note.value)}
              </small>
            </div>
            <button className="btn" onClick={() => void remove(note.key)}>
              {t(lang, 'uiDelete')}
            </button>
          </div>
        )
      })}
      {notes?.length === 0 && <p className="settings-empty">{t(lang, 'uiNoAppNotesYet')}</p>}
      {!notes && !status && <p className="settings-empty">{t(lang, 'uiLoading')}</p>}
      {status && (
        <p className="settings-empty" role="status">
          {status}
        </p>
      )}
    </div>
  )
}
