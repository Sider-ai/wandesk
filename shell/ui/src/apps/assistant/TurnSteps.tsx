import { t as translate } from '../../lib/i18n'
import type { StepEntry, TurnPart } from './model'
import { useState } from 'react'
import { MESSAGES, type Language } from '../../lib/i18n'
import MarkdownView from '../../kit/MarkdownView'
import { Glyph } from '../../kit/UiKit'

export function stepLabel(name: string | undefined, lang: Language) {
  const msg = MESSAGES[lang]
  const labels: Record<string, string> = {
    schedule: translate(lang, 'uiSchedule'),
    read_file: msg.asReadFile,
    write_file: msg.asWriteFile,
    fs: msg.asListFiles,
    desktop: msg.asUseDesktop,
    app_help: translate(lang, 'uiReadAppManual'),
    app_run: msg.asUseApp,
    app_source: lang === 'zh-TW' ? '編輯應用源碼' : lang.startsWith('zh') ? '编辑应用源码' : 'Edit app source',
    app_screenshot: translate(lang, 'uiInspectAppScreen'),
    desktop_screenshot: msg.visionActInspect,
    desktop_actions: msg.asUseDesktop,
    bash: lang === 'zh-TW' ? '執行命令' : lang.startsWith('zh') ? '执行命令' : 'Run command',
    db: translate(lang, 'uiAccessDatabase'),
    db_list: translate(lang, 'uiListDatabases'),
    db_sql: translate(lang, 'uiAccessDatabase'),
    kv: translate(lang, 'uiAppStorage'),
    service: msg.asGenerateImage,
    generate_image: msg.asGenerateImage,
    web_search: translate(lang, 'uiWebSearch'),
  }
  return labels[name || ''] || msg.asActions
}

function formatDuration(ms: number, lang: Language): string {
  const totalSec = Math.max(1, Math.round(ms / 1000))
  if (totalSec < 60) return translate(lang, 'uiS', { v0: totalSec })
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return s > 0 ? translate(lang, 'uiMS', { v0: m, v1: s }) : translate(lang, 'uiM', { v0: m })
}

function formatStepText(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (Array.isArray(v)) {
    return v
      .map((b: any) => {
        if (typeof b === 'string') return b
        if (b && typeof b === 'object') {
          if (b.type === 'input_text' || b.type === 'output_text' || b.type === 'text') {
            return typeof b.text === 'string' ? b.text : ''
          }
          if (b.type === 'input_image' || b.type === 'image') return '[Image]'
        }
        try {
          return JSON.stringify(b, null, 2)
        } catch {
          return String(b)
        }
      })
      .filter(Boolean)
      .join('\n')
  }
  try {
    return JSON.stringify(v, null, 2)
  } catch {
    return String(v)
  }
}

function StepDetailRow({ step, lang }: { step: StepEntry; lang: Language }) {
  const [expanded, setExpanded] = useState(false)
  const msg = MESSAGES[lang]
  const inputText = formatStepText(step.input)
  const outputText = formatStepText(step.output || step.error)
  const hasDetail = Boolean(inputText || outputText)

  return (
    <li className={step.failed ? 'failed' : ''}>
      <button
        type="button"
        className={`as-turn-step-btn${hasDetail ? ' clickable' : ''}${expanded ? ' open' : ''}`}
        aria-expanded={hasDetail ? expanded : undefined}
        onClick={() => hasDetail && setExpanded((v) => !v)}
      >
        <span className="mk">
          {!step.done ? (
            <span className="spinner" />
          ) : (
            <Glyph name={step.failed || step.unconfirmed ? 'x' : 'tick'} size={13} sw={2.2} />
          )}
        </span>
        <span className="as-turn-step-label">{step.label}</span>
        {step.unconfirmed && <span className="as-turn-tag">{msg.asNotConfirmed}</span>}
        {step.failed && <span className="as-turn-tag bad">{msg.activityFailed}</span>}
        {hasDetail && <Glyph name="chev" size={12} className="as-step-chev" />}
      </button>
      {expanded && hasDetail && (
        <div className="as-step-detail">
          {inputText && (
            <div className="as-step-io">
              <div className="as-step-io-label">{translate(lang, 'uiInput')}</div>
              <pre>{inputText}</pre>
            </div>
          )}
          {outputText && (
            <div className="as-step-io">
              <div className="as-step-io-label">{translate(lang, 'uiOutput')}</div>
              <pre className={step.failed ? 'is-err' : ''}>{outputText}</pre>
            </div>
          )}
        </div>
      )}
    </li>
  )
}

export function TurnProcessFold({
  parts,
  liveSteps,
  active,
  durationMs,
  lang,
}: {
  parts: TurnPart[]
  liveSteps: StepEntry[]
  active: boolean
  durationMs: number
  lang: Language
}) {
  const [open, setOpen] = useState(false)
  const allSteps: StepEntry[] = [...parts.flatMap((p) => (p.kind === 'steps' ? p.steps : [])), ...liveSteps]
  const stepCount = allSteps.length
  const latestRunning = [...allSteps].reverse().find((s) => !s.done) ?? allSteps[allSteps.length - 1]
  const hasError = allSteps.some((s) => s.failed || s.unconfirmed)

  const summary = active
    ? latestRunning?.label || translate(lang, 'uiWorking')
    : stepCount > 0
      ? translate(lang, 'uiWorkedForSteps', { v0: formatDuration(durationMs, lang), v1: stepCount })
      : translate(lang, 'uiWorkedFor', { v0: formatDuration(durationMs, lang) })

  return (
    <div className={`as-turn-fold${open ? ' open' : ''}${active ? ' live' : ''}`}>
      <button type="button" className="as-turn-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {active && <span className="spinner as-turn-spin" />}
        <span key={active ? latestRunning?.key || 'live' : 'done'} className={`as-turn-label${active ? ' swap' : ''}`}>
          {summary}
        </span>
        {active && stepCount > 0 && (
          <span className="as-turn-meta">· {translate(lang, 'uiValue', { v0: stepCount })}</span>
        )}
        {!active && hasError && (
          <span className="as-turn-warn" aria-hidden="true">
            •
          </span>
        )}
        <Glyph name="chev" size={13} className="as-turn-chev" />
      </button>
      <div className="as-turn-panel">
        <div className="as-turn-panel-inner">
          <div className="as-turn-body">
            {parts.map((p) =>
              p.kind === 'text' ? (
                <div key={`pt-${p.id}`} className="as-turn-note">
                  <MarkdownView lang={lang} text={p.text} />
                </div>
              ) : (
                <ol key={`ps-${p.id}`} className="as-turn-steps">
                  {p.steps.map((step) => (
                    <StepDetailRow key={step.key} step={step} lang={lang} />
                  ))}
                </ol>
              ),
            )}
            {liveSteps.length > 0 && (
              <ol className="as-turn-steps">
                {liveSteps.map((step) => (
                  <StepDetailRow key={step.key} step={step} lang={lang} />
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
