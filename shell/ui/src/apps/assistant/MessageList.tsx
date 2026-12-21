import { t as translate } from '../../lib/i18n'
import type { AgentRow, StepEntry, Block, WindowAssistantContext } from './model'
import type { DesktopMessages } from '../../lib/i18n'
import { TurnProcessFold } from './TurnSteps'
import type { assistantLabels } from './labels'
import { type Submission } from './draft'
import { fmt, type Language } from '../../lib/i18n'
import AppIcon from '../../kit/AppIcon'
import FileIcon from '../../kit/FileIcon'
import MarkdownView from '../../kit/MarkdownView'
import { Glyph } from '../../kit/UiKit'
import { appForFile } from '../catalog'

interface Props {
  listRef: React.RefObject<HTMLDivElement>
  bottomPinned: React.MutableRefObject<boolean>
  setShowScrollBtn: React.Dispatch<React.SetStateAction<boolean>>
  olderCursor: number | null
  loadingOlder: boolean
  loadOlder: () => Promise<void>
  msg: DesktopMessages
  activeId: string | null
  loadedId: string | null
  initializing?: boolean
  visibleItems: Block[]
  pending: Submission | undefined
  streamText: string
  liveSteps: StepEntry[]
  windowContext: WindowAssistantContext | undefined
  t: ReturnType<typeof assistantLabels>
  submitPrompt: (textOverride?: string, retry?: Submission) => Promise<void>
  historySegments: { key: string; date: string; showDate: boolean; items: Block[] }[]
  busy: boolean
  queue: { request_id: string; text: string; files: string[] }[]
  setRecallTarget: React.Dispatch<React.SetStateAction<{ id: number; text: string; files?: string[] } | null>>
  formatClock: (ts: number) => string
  lang: Language
  onOpenAppRef: React.MutableRefObject<
    (appId: string, filePath?: string, opts?: { background?: boolean; reload?: boolean }) => void
  >
  copiedId: number | null
  copyMessage: (id: number, text: string) => void
  forkConversation: (
    opts: { through?: number; before?: number },
    draft?: { text: string; files?: string[] },
  ) => Promise<void>
  rows: AgentRow[]
  sending: boolean
  isCreditsExhausted: boolean
}
export function MessageList({
  listRef,
  bottomPinned,
  setShowScrollBtn,
  olderCursor,
  loadingOlder,
  loadOlder,
  msg,
  activeId,
  loadedId,
  initializing,
  visibleItems,
  pending,
  streamText,
  liveSteps,
  windowContext,
  t,
  submitPrompt,
  historySegments,
  busy,
  queue,
  setRecallTarget,
  formatClock,
  lang,
  onOpenAppRef,
  copiedId,
  copyMessage,
  forkConversation,
  rows,
  sending,
  isCreditsExhausted,
}: Props) {
  return (
    <>
      <div
        className="ai-feed"
        ref={listRef}
        onScroll={() => {
          const el = listRef.current
          if (!el) return
          bottomPinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140
          setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 180)
        }}
      >
        <div className="ai-feed-inner">
          {olderCursor && (
            <div className="ai-feed-more">
              <button
                type="button"
                className="ai-earlier-btn"
                disabled={loadingOlder}
                aria-busy={loadingOlder}
                onClick={loadOlder}
              >
                {msg.asEarlier}
              </button>
            </div>
          )}
          {(initializing || (activeId && loadedId !== activeId)) &&
            visibleItems.length === 0 &&
            !pending &&
            !streamText && (
              <div className="ai-chat-skel" role="status" aria-label={translate(lang, 'uiLoadingConversation')}>
                <div className="ai-skel-me" />
                <div className="ai-skel-lines">
                  <div className="ai-skel-line w75" />
                  <div className="ai-skel-line w50" />
                </div>
              </div>
            )}
          {!initializing && (!activeId || loadedId === activeId) && !pending &&
            visibleItems.length === 0 &&
            !streamText &&
            liveSteps.length === 0 && (
              <div className="ai-empty">
                <div className="ai-orb" />
                <h3>{windowContext ? translate(lang, 'uiWorkIn', { v0: windowContext.appName }) : t.welcomeTitle}</h3>
                <p>{windowContext ? fmt(msg.asWinSub, { app: windowContext.appName }) : t.welcomeSub}</p>
                <div className="ai-prompts">
                  {(windowContext
                    ? [
                        fmt(msg.asWinPrompt1, { app: windowContext.appName }),
                        fmt(msg.asWinPrompt2, { app: windowContext.appName }),
                        msg.asWinPrompt3,
                      ]
                    : t.prompts
                  ).map((p) => (
                    <button key={p} type="button" className="ai-prompt-chip" onClick={() => submitPrompt(p)}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

          {historySegments.map((segment) => (
            <section key={segment.key} className="ai-history-segment">
              {segment.showDate && <div className="ai-history-date">{segment.date}</div>}
              {segment.items.map((it) => {
                if (it.kind === 'user') {
                  return (
                    <div data-history-row={it.id} key={it.id} className="ai-msg user">
                      <div className="ai-bubble">
                        {it.text}
                        {it.files?.map((path) => (
                          <div key={path} className="ai-msg-file">
                            {path}
                          </div>
                        ))}
                      </div>
                      <div className="as-acts user-foot">
                        <button
                          type="button"
                          className="as-icon-act"
                          title={translate(lang, 'uiRecallMessage')}
                          aria-label={translate(lang, 'uiRecallMessage')}
                          disabled={busy || !!pending || !!queue.length}
                          onClick={() => setRecallTarget({ id: it.id, text: it.text, files: it.files })}
                        >
                          <Glyph name="undo" size={13} />
                        </button>
                        <span className="cost">{formatClock(it.created)}</span>
                      </div>
                    </div>
                  )
                }
                if (it.kind === 'status') {
                  return (
                    <div data-history-row={it.id} key={it.id} role="status" className="ai-status-line">
                      {it.text}
                    </div>
                  )
                }
                const isLastBlock = it === visibleItems[visibleItems.length - 1]
                const isActiveTurn = isLastBlock && busy
                const lastPart = it.parts[it.parts.length - 1]
                const turnLiveSteps = isActiveTurn ? liveSteps : []
                const finalTextPart =
                  lastPart?.kind === 'text' && (!isActiveTurn || (!streamText && turnLiveSteps.length === 0))
                    ? lastPart
                    : null
                const processParts = finalTextPart ? it.parts.slice(0, -1) : it.parts
                const showFold = processParts.length > 0 || turnLiveSteps.length > 0
                const durationMs = Math.max(1000, it.ended - it.started)

                return (
                  <div data-history-row={it.id} key={it.id} className="ai-msg assistant">
                    <div className="ai-bubble">
                      {showFold && (
                        <TurnProcessFold
                          parts={processParts}
                          liveSteps={turnLiveSteps}
                          active={isActiveTurn}
                          durationMs={durationMs}
                          lang={lang}
                        />
                      )}
                      {finalTextPart && (
                        <MarkdownView
                          lang={lang}
                          text={finalTextPart.text}
                          onOpenPath={(fp) => onOpenAppRef.current(appForFile(fp).id, fp, { background: false })}
                        />
                      )}
                      {isActiveTurn && streamText && (
                        <MarkdownView
                          lang={lang}
                          text={streamText}
                          onOpenPath={(fp) => onOpenAppRef.current(appForFile(fp).id, fp, { background: false })}
                        />
                      )}
                      {it.cards.length > 0 && (
                        <div className="as-file-cards">
                          {it.cards.map((card) => (
                            <button
                              key={card.key}
                              type="button"
                              className="as-file"
                              title={card.sub || card.title}
                              onClick={() => onOpenAppRef.current(card.appId, card.filePath, { background: false })}
                            >
                              {card.filePath ? (
                                <FileIcon path={card.filePath} size={18} />
                              ) : (
                                <AppIcon id={card.appId} size={18} />
                              )}
                              <b>{card.title}</b>
                              <em>↗</em>
                            </button>
                          ))}
                        </div>
                      )}
                      {!isActiveTurn && finalTextPart && (
                        <div className="as-acts">
                          <button
                            type="button"
                            className="as-icon-act"
                            title={copiedId === finalTextPart.id ? t.copied : t.copy}
                            aria-label={copiedId === finalTextPart.id ? t.copied : t.copy}
                            onClick={() => copyMessage(finalTextPart.id, finalTextPart.text)}
                          >
                            <Glyph name={copiedId === finalTextPart.id ? 'tick' : 'copy'} size={14} />
                          </button>
                          {it.lastAssistantId > 0 && (
                            <button
                              type="button"
                              className="as-icon-act"
                              title={translate(lang, 'uiForkNewConversationFromHere')}
                              aria-label={translate(lang, 'uiForkNewConversationFromHere')}
                              disabled={busy || !!pending}
                              onClick={() => void forkConversation({ through: it.lastAssistantId })}
                            >
                              <Glyph name="branch" size={14} />
                            </button>
                          )}
                          <span className="cost">
                            {formatClock(finalTextPart.created)}
                            {it.credits != null ? ` · ${it.credits} ${msg.creditsUnit}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </section>
          ))}

          {pending &&
            !queue.some((q) => q.request_id === pending.request_id) &&
            !rows.some((row) => row.request_id === pending.request_id) && (
              <div className="ai-msg user" role="status">
                <div className="ai-bubble">{pending.text || pending.selection.files.join('、')}</div>
                {!sending && (
                  <div className="as-acts">
                    <button type="button" onClick={() => submitPrompt(undefined, pending)}>
                      <Glyph name="reload" size={13} />
                      <span>{t.retry}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

          {busy && visibleItems[visibleItems.length - 1]?.kind !== 'turn' && (
            <div className="ai-msg assistant streaming">
              <div className="ai-bubble">
                {liveSteps.length > 0 && (
                  <TurnProcessFold parts={[]} liveSteps={liveSteps} active durationMs={1000} lang={lang} />
                )}
                {streamText ? (
                  <MarkdownView lang={lang} text={streamText} />
                ) : liveSteps.length === 0 ? (
                  <div role="status" className="ai-status-line">
                    <span className="spinner" style={{ width: 12, height: 12, marginRight: 6, verticalAlign: -2 }} />
                    {t.working}
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {isCreditsExhausted && (
            <div className="as-credit-card">
              <div>
                <b>{msg.asNoCredits}</b>
              </div>
              <button type="button" className="btn pri" onClick={() => onOpenAppRef.current('settings')}>
                {msg.topUp}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
