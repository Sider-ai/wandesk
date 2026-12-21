import { memo, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { MESSAGES, type Language } from '../lib/i18n'

function CodeBlock({ code, language, copyLabel }: { code: string; language: string; copyLabel: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="md-code-wrap">
      <div className="md-code-head">
        <span>{language}</span>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(code)
              setCopied(true)
            } catch {
              setCopied(false)
            }
          }}
        >
          {copied ? '✓' : copyLabel}
        </button>
      </div>
      <pre className="md-pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function isCloudPathHref(href?: string): string | null {
  if (!href || !href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/')) return null
  try {
    return decodeURIComponent(href.split('#')[0].split('?')[0])
  } catch {
    return href.split('#')[0].split('?')[0]
  }
}

function buildComponents(lang: Language, onOpenPath?: (path: string) => void): Components {
  return {
    pre({ node, children }) {
      const child = node?.children[0]
      if (child?.type !== 'element' || child.tagName !== 'code') return <pre>{children}</pre>
      const code = child.children
        .map((c) => (c.type === 'text' ? c.value : ''))
        .join('')
        .replace(/\n$/, '')
      const language = String(child.properties.className || '').replace(/^language-/, '')
      return <CodeBlock code={code} language={language} copyLabel={MESSAGES[lang].asCopy} />
    },
    table: ({ children }) => (
      <div className="md-table-wrap" style={{ overflowX: 'auto' }}>
        <table className="md-table">{children}</table>
      </div>
    ),
    a: ({ children, href }) => {
      const cloudPath = onOpenPath ? isCloudPathHref(href) : null
      if (cloudPath && onOpenPath) {
        return (
          <a
            className="md-link"
            href={href}
            onClick={(e) => {
              e.preventDefault()
              onOpenPath(cloudPath)
            }}
          >
            {children}
          </a>
        )
      }
      return (
        <a className="md-link" href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      )
    },
    img: ({ alt }) => <span>{alt}</span>,
  }
}

const renderers = new Map<Language, Components>()
function components(lang: Language, onOpenPath?: (path: string) => void): Components {
  if (onOpenPath) return buildComponents(lang, onOpenPath)
  const existing = renderers.get(lang)
  if (existing) return existing
  const result = buildComponents(lang)
  renderers.set(lang, result)
  return result
}

export default memo(function MarkdownView({
  text,
  lang,
  onOpenPath,
}: {
  text: string
  lang: Language
  onOpenPath?: (path: string) => void
}) {
  return (
    <div className="md-body">
      <Markdown
        components={components(lang, onOpenPath)}
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
        rehypePlugins={[rehypeKatex]}
      >
        {text}
      </Markdown>
    </div>
  )
})
