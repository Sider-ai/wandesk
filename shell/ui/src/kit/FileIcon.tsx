export type FileIconKind =
  | 'folder'
  | 'doc'
  | 'slides'
  | 'sheet'
  | 'pdf'
  | 'text'
  | 'code'
  | 'image'
  | 'audio'
  | 'video'
  | 'archive'
  | 'generic'

const EXT_KIND: Record<string, FileIconKind> = {
  // Documents
  docx: 'doc', doc: 'doc', rtf: 'doc', odt: 'doc', pages: 'doc',
  // Presentations
  pptx: 'slides', ppt: 'slides', odp: 'slides', key: 'slides',
  // Spreadsheets
  xlsx: 'sheet', xls: 'sheet', csv: 'sheet', tsv: 'sheet', ods: 'sheet', numbers: 'sheet',
  // PDF
  pdf: 'pdf',
  // Plain text / Markdown
  md: 'text', markdown: 'text', txt: 'text', log: 'text',
  // Code & structured data
  js: 'code', mjs: 'code', cjs: 'code', jsx: 'code', ts: 'code', tsx: 'code',
  py: 'code', go: 'code', rs: 'code', java: 'code', c: 'code', cpp: 'code', h: 'code',
  rb: 'code', php: 'code', sh: 'code', bash: 'code', zsh: 'code',
  html: 'code', htm: 'code', css: 'code', scss: 'code', less: 'code',
  json: 'code', yaml: 'code', yml: 'code', toml: 'code', xml: 'code', sql: 'code', env: 'code',
  // Images
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image',
  svg: 'image', bmp: 'image', ico: 'image', avif: 'image', heic: 'image', psd: 'image',
  // Audio
  mp3: 'audio', wav: 'audio', flac: 'audio', m4a: 'audio', ogg: 'audio', aac: 'audio', opus: 'audio', mid: 'audio', midi: 'audio',
  // Video
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video', avi: 'video', m4v: 'video',
  // Archives
  zip: 'archive', tar: 'archive', gz: 'archive', tgz: 'archive', bz2: 'archive', xz: 'archive', rar: 'archive', '7z': 'archive',
}

export function fileIconKind(filePath?: string, isDir?: boolean): FileIconKind {
  if (isDir) return 'folder'
  if (!filePath) return 'generic'
  const base = filePath.split('/').pop() || ''
  const dot = base.lastIndexOf('.')
  if (dot <= 0) return 'generic'
  const ext = base.slice(dot + 1).toLowerCase()
  return EXT_KIND[ext] || 'generic'
}

export default function FileIcon({
  path,
  isDir,
  kind,
  size = 32,
  className = '',
}: {
  path?: string
  isDir?: boolean
  kind?: FileIconKind
  size?: number
  className?: string
}) {
  const resolved = kind || fileIconKind(path, isDir)
  return (
    <span
      className={`wd-file-icon ${className}`.trim()}
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <img
        src={`/icons/files/${resolved}.webp`}
        alt=""
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
      />
    </span>
  )
}
