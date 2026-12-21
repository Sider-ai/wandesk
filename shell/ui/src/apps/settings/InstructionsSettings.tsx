import { useEffect, useState } from 'react'
import { instructionsApi, type AssistantInstructions } from '../../lib/api'
import { t, type Language } from '../../lib/i18n'

export function InstructionsSettings({ lang }: { lang: Language }) {
  const [saved, setSaved] = useState<AssistantInstructions | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const apply = (next: AssistantInstructions) => {
    setSaved(next)
    setDraft(next.content)
  }

  useEffect(() => {
    let active = true
    instructionsApi
      .get()
      .then((next) => {
        if (active) apply(next)
      })
      .catch((e: Error) => {
        if (active) setMsg({ kind: 'err', text: e.message })
      })
    return () => {
      active = false
    }
  }, [])

  const run = async (action: () => Promise<AssistantInstructions>, okText: string) => {
    setBusy(true)
    setMsg(null)
    try {
      apply(await action())
      setMsg({ kind: 'ok', text: okText })
    } catch (e) {
      setMsg({ kind: 'err', text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const dirty = !!saved && draft !== saved.content
  const tooLong = !!saved && draft.length > saved.limit
  const isDefault = draft === saved?.default

  return (
    <div className="set-box">
      <div className="set-row">
        <div>
          <b>{t(lang, 'uiSystemPrompt')}</b>
        </div>
        {saved && (
          <span className="v">{saved.custom ? t(lang, 'uiPromptCustomized') : t(lang, 'uiPromptDefault')}</span>
        )}
      </div>
      <div className="set-row set-prompt">
        <textarea
          value={draft}
          spellCheck={false}
          disabled={!saved}
          aria-label={t(lang, 'uiSystemPrompt')}
          onChange={(e) => {
            setDraft(e.target.value)
            setMsg(null)
          }}
        />
      </div>
      <div className="set-row set-provider-foot">
        <div>
          {saved && (
            <small className={tooLong ? 'set-prompt-over' : undefined}>
              {draft.length.toLocaleString()} / {saved.limit.toLocaleString()}
            </small>
          )}
        </div>
        <div className="set-provider-actions">
          {saved && !isDefault && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() =>
                saved.custom
                  ? void run(instructionsApi.reset, t(lang, 'uiPromptRestored'))
                  : setDraft(saved.default)
              }
            >
              {t(lang, 'uiRestoreDefault')}
            </button>
          )}
          <button
            type="button"
            className="btn pri"
            disabled={busy || !dirty || tooLong || !draft.trim()}
            onClick={() => void run(() => instructionsApi.save(draft), t(lang, 'uiPromptSaved'))}
          >
            {busy ? t(lang, 'uiSaving') : t(lang, 'uiSave2')}
          </button>
        </div>
      </div>
      {msg && (
        <div className={`set-row set-provider-msg ${msg.kind}`}>
          <span>{msg.text}</span>
        </div>
      )}
    </div>
  )
}
