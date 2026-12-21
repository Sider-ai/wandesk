// Unified 2-layer Command Registry for Wandesk Documents (Word).
// Exposes `app.commands(query?)` and `app.exec(id, args?)` with human units,
// semantic targeting (match / paragraph / selection), automatic undo-stack integration,
// and self-explaining error messages.

const TWIPS_PER_INCH = 1440;
const TWIPS_PER_CM = TWIPS_PER_INCH / 2.54;
const TWIPS_PER_PT = 20;

const NAMED_COLORS = {
  auto: 'auto',
  black: '000000',
  white: 'FFFFFF',
  red: 'DC2626',
  blue: '2563EB',
  green: '16A34A',
  orange: 'EA580C',
  yellow: 'CA8A04',
  purple: '9333EA',
  pink: 'DB2777',
  gray: '6B7280',
  grey: '6B7280',
  navy: '1E3A8A',
  teal: '0D9488',
};

function toHexColor(value, allowAuto = true) {
  if (value === undefined || value === null) return undefined;
  const raw = String(value).trim();
  if (!raw) return undefined;
  const lower = raw.toLowerCase();
  if (lower in NAMED_COLORS) {
    if (lower === 'auto' && !allowAuto) return '000000';
    return NAMED_COLORS[lower];
  }
  const stripped = raw.startsWith('#') ? raw.slice(1) : raw;
  if (/^[0-9a-fA-F]{3}$/.test(stripped)) {
    return stripped
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(stripped)) {
    return stripped.toUpperCase();
  }
  throw new Error(`Invalid color "${value}". Use "#RRGGBB", "RRGGBB", "auto", or a named color (e.g. "red", "blue").`);
}

function cmToTwips(cm) {
  return Math.round(Number(cm) * TWIPS_PER_CM);
}

function ptToTwips(pt) {
  return Math.round(Number(pt) * TWIPS_PER_PT);
}

function normalizeAlign(align) {
  if (!align) return undefined;
  const map = {
    left: 'left',
    center: 'center',
    centre: 'center',
    right: 'right',
    justify: 'both',
    justified: 'both',
    both: 'both',
    distribute: 'distribute',
    thaiDistribute: 'thaiDistribute',
  };
  const key = String(align).trim();
  if (!(key in map)) {
    throw new Error(`Invalid alignment "${align}". Valid values: left, center, right, justify (both), distribute.`);
  }
  return map[key];
}

function paragraphPlainText(p) {
  return (p?.runs || []).map((r) => r.text || '').join('');
}

function requireEngine(ctx, { writable = true } = {}) {
  const engine = ctx.getEngine();
  if (!engine) {
    throw new Error('No document is currently open in the editor. Call file.open or file.write_markdown first.');
  }
  if (writable && (engine.readOnly || engine.viewOnly)) {
    throw new Error('The current document is read-only or view-only.');
  }
  return engine;
}

/**
 * Resolve one or more target ranges [start, end] inside the document model.
 * Priority: explicit start/end -> match string -> paragraph index -> all -> current selection.
 */
function resolveTargets(engine, args = {}, { defaultToParagraph = false } = {}) {
  const model = engine.model;
  if (Number.isInteger(args.start) && Number.isInteger(args.end)) {
    return [[args.start, args.end]];
  }
  if (typeof args.match === 'string' && args.match.length > 0) {
    const matches = model.findMatches(args.match, {
      matchCase: Boolean(args.matchCase),
      wholeWord: Boolean(args.wholeWord),
    });
    if (!matches.length) {
      throw new Error(`Text "${args.match}" was not found in the document.`);
    }
    if (args.all) {
      return matches.map((m) => [m.start, m.end]);
    }
    const idx = Number.isInteger(args.occurrence) ? args.occurrence - 1 : 0;
    const chosen = matches[idx];
    if (!chosen) {
      throw new Error(`Occurrence ${args.occurrence} out of range (found ${matches.length} match(es) for "${args.match}").`);
    }
    return [[chosen.start, chosen.end]];
  }
  if (Number.isInteger(args.paragraph)) {
    const idx = args.paragraph;
    if (idx < 0 || idx >= model.paragraphs.length) {
      throw new Error(`Paragraph index ${idx} out of range (0..${Math.max(0, model.paragraphs.length - 1)}).`);
    }
    const start = model.paragraphOffset(idx);
    const len = paragraphPlainText(model.paragraphs[idx]).length;
    return [[start, start + len]];
  }
  if (args.all) {
    const total = model.paragraphs.reduce((acc, p, i) => acc + paragraphPlainText(p).length + (i > 0 ? 1 : 0), 0);
    return [[0, total]];
  }
  const [a, b] = model.range || [0, 0];
  if (a === b && defaultToParagraph) {
    return [[a, a]];
  }
  return [[a, b]];
}

function applySelection(engine, start, end) {
  engine.finishComposition();
  engine.model.select(start, end);
  engine.caretAffinity = 'forward';
  engine.caretPage = null;
  engine.preferredX = null;
  engine.syncInput();
  engine.paint();
  engine.onSelection();
}

export function createDocumentsCommands(ctx) {
  const defs = [
    // ================= file.* =================
    {
      id: 'file.overview',
      group: 'file',
      summary: 'Return document path, name, dirty state, paragraph/word counts, and undo/redo availability.',
      args: {},
      run() {
        const base = ctx.overview();
        const engine = ctx.getEngine();
        const text = ctx.getText() || '';
        const words = text.trim() ? text.trim().split(/\s+/).length : 0;
        return {
          ...base,
          paragraphs: engine?.model?.paragraphs?.length ?? 0,
          words,
          canUndo: Boolean(engine?.session?.history?.length),
          canRedo: Boolean(engine?.session?.future?.length),
        };
      },
    },
    {
      id: 'file.open',
      group: 'file',
      summary: 'Open a cloud document by path.',
      args: { path: 'string (required, e.g. "/Documents/report.docx")' },
      async run(args) {
        if (!args?.path) throw new Error('file.open requires { path: "/Documents/..." }.');
        return await ctx.openPath(args.path);
      },
    },
    {
      id: 'file.save',
      group: 'file',
      summary: 'Flush autosave for the current document, or save a copy to a new cloud path.',
      args: { path: 'string (optional)', overwrite: 'boolean (optional)' },
      async run(args = {}) {
        if (args.path) {
          return await ctx.saveAs(args.path, { overwrite: args.overwrite ?? true });
        }
        const doc = ctx.getDoc();
        if (!doc) throw new Error('No document is currently open. Call file.open or file.write_markdown first.');
        await doc.flush();
        return { path: doc.path, name: doc.name, dirty: Boolean(doc.dirty) };
      },
    },
    {
      id: 'file.write_markdown',
      group: 'file',
      summary: 'Replace the entire document from Markdown and optionally save to a cloud .docx path.',
      args: { markdown: 'string (required)', path: 'string (optional, e.g. "/Documents/report.docx")' },
      async run(args) {
        if (typeof args?.markdown !== 'string') {
          throw new Error('file.write_markdown requires { markdown: "...", path?: "/Documents/..." }.');
        }
        return await ctx.writeMarkdown(args.markdown, args.path);
      },
    },
    {
      id: 'file.read_text',
      group: 'file',
      summary: 'Read plain text of the current open document, or read a cloud text file if path is given.',
      args: { path: 'string (optional)' },
      async run(args = {}) {
        if (args.path) return { path: args.path, text: await ctx.readFile(args.path) };
        return { text: ctx.getText() };
      },
    },

    // ================= edit.* =================
    {
      id: 'edit.undo',
      group: 'edit',
      summary: 'Undo one or more recent edits.',
      args: { steps: 'integer >= 1 (default 1)' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const steps = Math.max(1, Number.isInteger(args.steps) ? args.steps : 1);
        let undone = 0;
        for (let i = 0; i < steps; i++) {
          if (!engine.session?.history?.length) break;
          engine.undo();
          undone++;
        }
        return { undone, canUndo: Boolean(engine.session?.history?.length), canRedo: Boolean(engine.session?.future?.length) };
      },
    },
    {
      id: 'edit.redo',
      group: 'edit',
      summary: 'Redo one or more undone edits.',
      args: { steps: 'integer >= 1 (default 1)' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const steps = Math.max(1, Number.isInteger(args.steps) ? args.steps : 1);
        let redone = 0;
        for (let i = 0; i < steps; i++) {
          if (!engine.session?.future?.length) break;
          engine.redo();
          redone++;
        }
        return { redone, canUndo: Boolean(engine.session?.history?.length), canRedo: Boolean(engine.session?.future?.length) };
      },
    },
    {
      id: 'edit.select',
      group: 'edit',
      summary: 'Select a text match, paragraph index, full document (all: true), or explicit [start, end] range.',
      args: { match: 'string?', occurrence: '1-based int?', paragraph: '0-based int?', all: 'boolean?', start: 'int?', end: 'int?' },
      run(args = {}) {
        const engine = requireEngine(ctx, { writable: false });
        const targets = resolveTargets(engine, args);
        const [start, end] = targets[0];
        applySelection(engine, start, end);
        return { range: [start, end] };
      },
    },
    {
      id: 'edit.insert_text',
      group: 'edit',
      summary: 'Insert text at the cursor, or before/after/replacing a matched string.',
      args: { text: 'string (required)', match: 'string?', position: '"replace"|"before"|"after" (default "replace")', occurrence: '1-based int?' },
      run(args = {}) {
        if (typeof args.text !== 'string') throw new Error('edit.insert_text requires { text: "..." }.');
        const engine = requireEngine(ctx);
        if (args.match) {
          const [[start, end]] = resolveTargets(engine, args);
          const pos = args.position || 'replace';
          if (pos === 'before') applySelection(engine, start, start);
          else if (pos === 'after') applySelection(engine, end, end);
          else applySelection(engine, start, end);
        }
        engine.execute(() => engine.model.replace(args.text));
        engine.focus();
        return { inserted: args.text.length, range: engine.model.range };
      },
    },
    {
      id: 'edit.delete_selection',
      group: 'edit',
      summary: 'Delete the current selection or a matched text range.',
      args: { match: 'string?', occurrence: '1-based int?', paragraph: '0-based int?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        if (args.match || Number.isInteger(args.paragraph)) {
          const [[start, end]] = resolveTargets(engine, args);
          applySelection(engine, start, end);
        }
        engine.deleteSelection();
        return { range: engine.model.range };
      },
    },
    {
      id: 'edit.find',
      group: 'edit',
      summary: 'Find all occurrences of a text string in the open document.',
      args: { query: 'string (required)', matchCase: 'boolean?', wholeWord: 'boolean?' },
      run(args = {}) {
        if (!args.query) throw new Error('edit.find requires { query: "..." }.');
        const engine = requireEngine(ctx, { writable: false });
        const matches = engine.model.findMatches(args.query, {
          matchCase: Boolean(args.matchCase),
          wholeWord: Boolean(args.wholeWord),
        });
        return { count: matches.length, matches: matches.slice(0, 50).map((m) => ({ start: m.start, end: m.end })) };
      },
    },
    {
      id: 'edit.replace',
      group: 'edit',
      summary: 'Find and replace text in the open document (preserves formatting and undo history).',
      args: { query: 'string (required)', text: 'string (required)', all: 'boolean (default true)', matchCase: 'boolean?', wholeWord: 'boolean?' },
      run(args = {}) {
        if (!args.query || typeof args.text !== 'string') {
          throw new Error('edit.replace requires { query: "...", text: "...", all?: true }.');
        }
        const engine = requireEngine(ctx);
        const count = engine.replaceMatches(
          args.query,
          args.text,
          { matchCase: Boolean(args.matchCase), wholeWord: Boolean(args.wholeWord) },
          args.all !== false,
        );
        return { replaced: count };
      },
    },
    {
      id: 'edit.list_paragraphs',
      group: 'edit',
      summary: 'List paragraphs with 0-based index, id, styleId, and text preview.',
      args: { offset: 'int (default 0)', limit: 'int (default 40)' },
      run(args = {}) {
        const engine = requireEngine(ctx, { writable: false });
        const offset = Math.max(0, Number.isInteger(args.offset) ? args.offset : 0);
        const limit = Math.max(1, Math.min(200, Number.isInteger(args.limit) ? args.limit : 40));
        const all = engine.model.paragraphs;
        const slice = all.slice(offset, offset + limit).map((p, i) => ({
          index: offset + i,
          id: p.id,
          styleId: p.styleId || 'Normal',
          text: paragraphPlainText(p).slice(0, 140),
        }));
        return { total: all.length, offset, items: slice };
      },
    },

    // ================= format.* =================
    {
      id: 'format.text',
      group: 'format',
      summary: 'Format character styles (font, size, bold, italic, underline, strike, color, highlight, shading, superscript/subscript, case) on a matched string, paragraph, or current selection.',
      args: {
        match: 'string? (target text; omit to format current selection)',
        all: 'boolean? (format all occurrences of match or entire document)',
        occurrence: '1-based int?',
        paragraph: '0-based int?',
        font: 'string? (sets fontAscii, fontHAnsi, fontEastAsia)',
        size: 'number? (pt, 1..1638, alias fontSize)',
        bold: 'boolean?',
        italic: 'boolean?',
        underline: 'boolean?',
        underlineStyle: 'string? ("none"|"single"|"double"|"dotted"|"dashed"|"wave")',
        underlineColor: 'string? ("#RRGGBB"|"auto"|color name)',
        strike: 'boolean | "none" | "single" | "double"?',
        color: 'string? ("#RRGGBB"|"auto"|color name like "red", "blue")',
        highlight: 'string? ("none"|"yellow"|"green"|"cyan"|"magenta"|"blue"|"red"|...)',
        shading: 'string? ("#RRGGBB"|"auto"|color name)',
        verticalAlign: '"baseline"|"superscript"|"subscript"?',
        capitalization: '"normal"|"allCaps"|"smallCaps"?',
        clear: 'boolean? (clear direct text formatting first)',
      },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const targets = resolveTargets(engine, args);
        const patch = {};
        if (typeof args.font === 'string' && args.font.trim()) {
          const f = args.font.trim();
          patch.fontAscii = f;
          patch.fontHAnsi = f;
          patch.fontEastAsia = f;
        }
        if (args.fontAscii) patch.fontAscii = args.fontAscii;
        if (args.fontHAnsi) patch.fontHAnsi = args.fontHAnsi;
        if (args.fontEastAsia) patch.fontEastAsia = args.fontEastAsia;
        const size = args.size ?? args.fontSize;
        if (size !== undefined) {
          patch.fontSize = Number(size);
          patch.fontSizeCs = Number(size);
        }
        if (args.bold !== undefined) {
          patch.bold = Boolean(args.bold);
          patch.boldCs = Boolean(args.bold);
        }
        if (args.italic !== undefined) {
          patch.italic = Boolean(args.italic);
          patch.italicCs = Boolean(args.italic);
        }
        if (args.underlineStyle !== undefined) {
          patch.underlineStyle = args.underlineStyle;
          patch.underline = args.underlineStyle !== 'none';
        } else if (args.underline !== undefined) {
          patch.underline = Boolean(args.underline);
        }
        if (args.underlineColor !== undefined) {
          patch.underlineColor = toHexColor(args.underlineColor, true);
          if (!('underline' in patch) && !('underlineStyle' in patch)) patch.underline = true;
        }
        const strike = args.strike ?? args.strikethrough;
        if (strike !== undefined) {
          patch.strikethrough = typeof strike === 'boolean' ? (strike ? 'single' : 'none') : strike;
        }
        if (args.color !== undefined) patch.color = toHexColor(args.color, true);
        if (args.highlight !== undefined) patch.highlight = String(args.highlight);
        if (args.shading !== undefined) patch.shading = toHexColor(args.shading, true);
        if (args.verticalAlign !== undefined) patch.verticalAlign = args.verticalAlign;
        if (args.capitalization !== undefined) patch.capitalization = args.capitalization;

        if (!args.clear && !Object.keys(patch).length) {
          throw new Error('format.text requires at least one formatting property (e.g. color, bold, size, font, highlight, clear).');
        }
        engine.execute(() => {
          let changed = false;
          for (const [start, end] of targets) {
            engine.model.select(start, end);
            if (args.clear) changed = Boolean(engine.model.clearDirectTextFormatting()) || changed;
            if (Object.keys(patch).length) changed = Boolean(engine.model.setRunFormat(patch)) || changed;
          }
          return changed;
        });
        engine.focus();
        return { matched: targets.length, applied: Object.keys(patch) };
      },
    },
    {
      id: 'format.paragraph',
      group: 'format',
      summary: 'Format paragraph alignment, line spacing, before/after spacing (pt), indents (cm or pt, positive first-line / negative hanging), RTL, pagination, or shading.',
      args: {
        match: 'string? (target paragraph containing text)',
        paragraph: '0-based int?',
        all: 'boolean?',
        align: '"left"|"center"|"right"|"justify"|"distribute"?',
        lineSpacing: 'number? (multiplier for auto, or pt for exact/atLeast)',
        lineRule: '"auto"|"exact"|"atLeast"? (default "auto")',
        spaceBeforePt: 'number? (pt, 0..600)',
        spaceAfterPt: 'number? (pt, 0..600)',
        indentLeftCm: 'number? (cm)',
        indentRightCm: 'number? (cm)',
        firstLineIndentCm: 'number? (cm; positive = first-line, negative = hanging)',
        indentLeftPt: 'number? (pt)',
        indentRightPt: 'number? (pt)',
        firstLineIndentPt: 'number? (pt; positive = first-line, negative = hanging)',
        rtl: 'boolean?',
        shading: 'string? ("#RRGGBB"|"auto"|color name)',
        keepNext: 'boolean?',
        keepLines: 'boolean?',
        pageBreakBefore: 'boolean?',
        clear: 'boolean?',
      },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const targets = resolveTargets(engine, args, { defaultToParagraph: true });
        const patch = {};
        const align = args.align ?? args.alignment;
        if (align !== undefined) patch.alignment = normalizeAlign(align);
        if (args.lineSpacing !== undefined) {
          patch.lineRule = args.lineRule || 'auto';
          patch.lineSpacing = Number(args.lineSpacing);
        }
        if (args.spaceBeforePt !== undefined) patch.spaceBefore = Number(args.spaceBeforePt);
        if (args.spaceAfterPt !== undefined) patch.spaceAfter = Number(args.spaceAfterPt);
        if (args.indentLeftCm !== undefined) patch.indentLeft = cmToTwips(args.indentLeftCm);
        else if (args.indentLeftPt !== undefined) patch.indentLeft = ptToTwips(args.indentLeftPt);
        if (args.indentRightCm !== undefined) patch.indentRight = cmToTwips(args.indentRightCm);
        else if (args.indentRightPt !== undefined) patch.indentRight = ptToTwips(args.indentRightPt);
        if (args.firstLineIndentCm !== undefined) patch.firstLine = cmToTwips(args.firstLineIndentCm);
        else if (args.firstLineIndentPt !== undefined) patch.firstLine = ptToTwips(args.firstLineIndentPt);
        if (args.rtl !== undefined) patch.bidi = Boolean(args.rtl);
        if (args.shading !== undefined) patch.paragraphShading = toHexColor(args.shading, true);
        if (args.keepNext !== undefined) patch.keepNext = Boolean(args.keepNext);
        if (args.keepLines !== undefined) patch.keepLines = Boolean(args.keepLines);
        if (args.pageBreakBefore !== undefined) patch.pageBreakBefore = Boolean(args.pageBreakBefore);

        if (!args.clear && !Object.keys(patch).length) {
          throw new Error('format.paragraph requires at least one property (e.g. align, lineSpacing, indentLeftCm, firstLineIndentCm, spaceAfterPt, clear).');
        }
        engine.execute(() => {
          let changed = false;
          for (const [start, end] of targets) {
            engine.model.select(start, end);
            if (args.clear) changed = Boolean(engine.model.clearDirectParagraphFormatting()) || changed;
            if (Object.keys(patch).length) changed = Boolean(engine.model.setParagraphFormat(patch)) || changed;
          }
          return changed;
        });
        engine.focus();
        return { matched: targets.length, applied: Object.keys(patch) };
      },
    },
    {
      id: 'format.style',
      group: 'format',
      summary: 'Apply a named paragraph or character style (or list available style IDs).',
      args: { styleId: 'string? (e.g. "Normal", "Heading1", "Title")', kind: '"paragraph"|"character" (default "paragraph")', match: 'string?', paragraph: '0-based int?', listAvailable: 'boolean?' },
      run(args = {}) {
        const engine = requireEngine(ctx, { writable: !args.listAvailable });
        const defs = engine.model.styles?.definitions || {};
        if (args.listAvailable || !args.styleId) {
          return {
            styles: Object.entries(defs).map(([id, def]) => ({ id, name: def.name, type: def.type })),
          };
        }
        if (!(args.styleId in defs)) {
          const valid = Object.keys(defs).slice(0, 20).join(', ');
          throw new Error(`Unknown styleId "${args.styleId}". Available styles include: ${valid}`);
        }
        const targets = resolveTargets(engine, args, { defaultToParagraph: true });
        engine.execute(() => {
          let changed = false;
          for (const [start, end] of targets) {
            engine.model.select(start, end);
            if (args.kind === 'character' || defs[args.styleId]?.type === 'character') {
              changed = Boolean(engine.model.setCharacterStyle(args.styleId)) || changed;
            } else {
              changed = Boolean(engine.model.setParagraphStyle(args.styleId)) || changed;
            }
          }
          return changed;
        });
        engine.focus();
        return { styleId: args.styleId, matched: targets.length };
      },
    },
    {
      id: 'format.list',
      group: 'format',
      summary: 'Toggle bullet or numbered list, change list indentation level, or restart numbering.',
      args: { kind: '"bullet"|"numbered"|"none"?', levelDelta: '1|-1?', restart: 'boolean?', match: 'string?', paragraph: '0-based int?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const [[start, end]] = resolveTargets(engine, args, { defaultToParagraph: true });
        applySelection(engine, start, end);
        if (args.kind === 'bullet' || args.kind === 'numbered' || args.kind === 'decimal') {
          engine.toggleList(args.kind === 'numbered' ? 'decimal' : args.kind);
        } else if (args.kind === 'none') {
          engine.toggleList(null);
        }
        if (Number.isInteger(args.levelDelta) && args.levelDelta !== 0) {
          engine.changeListLevel(args.levelDelta);
        }
        if (args.restart) engine.restartNumbering();
        return { range: engine.model.range };
      },
    },
    {
      id: 'format.indent_step',
      group: 'format',
      summary: 'Increase (+1) or decrease (-1) paragraph indent by one tab stop.',
      args: { delta: '1 | -1 (required)', match: 'string?', paragraph: '0-based int?' },
      run(args = {}) {
        const delta = Number(args.delta);
        if (!Number.isFinite(delta) || delta === 0) throw new Error('format.indent_step requires { delta: 1 | -1 }.');
        const engine = requireEngine(ctx);
        const [[start, end]] = resolveTargets(engine, args, { defaultToParagraph: true });
        applySelection(engine, start, end);
        engine.adjustIndent(delta > 0 ? 1 : -1);
        return { delta: delta > 0 ? 1 : -1 };
      },
    },
    {
      id: 'format.clear',
      group: 'format',
      summary: 'Clear direct text and/or paragraph formatting on selection, match, or paragraph.',
      args: { scope: '"all"|"text"|"paragraph" (default "all")', match: 'string?', paragraph: '0-based int?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const [[start, end]] = resolveTargets(engine, args, { defaultToParagraph: true });
        applySelection(engine, start, end);
        const scope = args.scope || 'all';
        if (scope === 'all' || scope === 'text') engine.clearDirectTextFormatting();
        if (scope === 'all' || scope === 'paragraph') engine.clearDirectParagraphFormatting();
        return { cleared: scope };
      },
    },
    {
      id: 'format.outline_level',
      group: 'format',
      summary: 'Set paragraph outline level (1..9 for heading levels, or 0/9 for body text).',
      args: { level: 'integer 0..9 (required)', match: 'string?', paragraph: '0-based int?' },
      run(args = {}) {
        if (!Number.isInteger(args.level)) throw new Error('format.outline_level requires { level: 0..9 }.');
        const engine = requireEngine(ctx);
        const [[start, end]] = resolveTargets(engine, args, { defaultToParagraph: true });
        applySelection(engine, start, end);
        engine.setOutlineLevel(args.level);
        return { level: args.level };
      },
    },

    // ================= insert.* =================
    {
      id: 'insert.image',
      group: 'insert',
      summary: 'Insert an image from a cloud path (e.g. "/Pictures/chart.png") or URL at the cursor.',
      args: { source: 'string (required)', widthCm: 'number?', heightCm: 'number?', widthPt: 'number?', heightPt: 'number?', alt: 'string?' },
      async run(args = {}) {
        if (!args.source) throw new Error('insert.image requires { source: "/Pictures/..." }.');
        return await ctx.insertImage(args.source, {
          widthCm: args.widthCm,
          heightCm: args.heightCm,
          widthPt: args.widthPt,
          heightPt: args.heightPt,
          alt: args.alt,
        });
      },
    },
    {
      id: 'insert.table',
      group: 'insert',
      summary: 'Insert a table at the cursor (or replacing/after match), optionally filling 2D cell data, header shading, header bold, repeating header rows, page break before, fit mode, or column widths in cm.',
      args: {
        rows: 'int 1..500? (inferred from data.length if data is given)',
        columns: 'int 1..32? (inferred from data[0].length if data is given)',
        data: 'string[][]? (2D array of cell texts to populate the table in one call)',
        match: 'string? (replace this placeholder text with the table)',
        pageBreakBefore: 'boolean? (insert a page break right before the table)',
        headerRows: 'int? (e.g. 1 for repeating header row across pages)',
        headerShading: 'string? ("#RRGGBB" or color name for row 0 cell background)',
        headerBold: 'boolean? (bold row 0 cells, default true when headerShading is set)',
        fit: '"page"|"contents"?',
        colWidthsCm: 'number[]?',
      },
      run(args = {}) {
        const data = Array.isArray(args.data) && args.data.length ? args.data : null;
        const rows = Number(args.rows ?? (data ? data.length : 0));
        const columns = Number(args.columns ?? (data ? Math.max(...data.map((r) => (Array.isArray(r) ? r.length : 0))) : 0));
        if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows < 1 || columns < 1) {
          throw new Error('insert.table requires positive integers { rows, columns } or non-empty 2D array { data: [[...], ...] }.');
        }
        const engine = requireEngine(ctx);
        if (args.match) {
          const [[start, end]] = resolveTargets(engine, { match: args.match });
          applySelection(engine, start, end);
          engine.deleteSelection();
        } else {
          const [a, b] = engine.model.range || [0, 0];
          if (a !== b) applySelection(engine, b, b);
        }
        if (args.pageBreakBefore) {
          engine.insertPageBreak();
        }
        const inserted = engine.insertTable(rows, columns);
        if (!inserted) throw new Error('Could not insert table at current cursor position.');

        const fillHeaderBold = args.headerBold ?? Boolean(args.headerShading);
        const headerShadeHex = args.headerShading ? toHexColor(args.headerShading, true) : null;
        if (data || headerShadeHex || fillHeaderBold) {
          const table = engine.model.tableContext?.table || engine.model.tables?.at(-1);
          if (table) {
            engine.execute(() => {
              const allParas = engine.model.paragraphs;
              const cellParaIndex = new Map();
              for (let pi = 0; pi < allParas.length; pi++) {
                const cid = allParas[pi].cellId;
                if (cid && !cellParaIndex.has(cid)) cellParaIndex.set(cid, pi);
              }
              for (let r = 0; r < table.rows.length; r++) {
                const row = table.rows[r];
                for (let c = 0; c < row.cells.length; c++) {
                  const cell = row.cells[c];
                  const pi = cellParaIndex.get(cell.id);
                  if (pi === undefined) continue;
                  const cellStart = engine.model.paragraphOffset(pi);
                  if (data && data[r] && data[r][c] !== undefined && data[r][c] !== null) {
                    const text = String(data[r][c]);
                    if (text) {
                      engine.model.select(cellStart, cellStart);
                      engine.model.replace(text);
                    }
                  }
                  if (r === 0 && (headerShadeHex || fillHeaderBold)) {
                    const updatedStart = engine.model.paragraphOffset(pi);
                    const updatedLen = paragraphPlainText(engine.model.paragraphs[pi]).length;
                    engine.model.select(updatedStart, updatedStart + updatedLen);
                    if (headerShadeHex) engine.model.setCellShading(headerShadeHex);
                    if (fillHeaderBold && updatedLen > 0) engine.model.setRunFormat({ bold: true, boldCs: true });
                  }
                }
              }
              return true;
            });
          }
        }
        if (Array.isArray(args.colWidthsCm) && args.colWidthsCm.length === columns) {
          engine.setTableProperties({ layout: 'fixed', columns: args.colWidthsCm.map(cmToTwips) });
        }
        if (args.fit) engine.fitTable(args.fit);
        if (Number.isInteger(args.headerRows) && args.headerRows >= 0) engine.setTableHeaderRows(args.headerRows);
        engine.focus();
        return { rows, columns, filled: Boolean(data) };
      },
    },
    {
      id: 'insert.break',
      group: 'insert',
      summary: 'Insert a page break or section break at the cursor.',
      args: { kind: '"page"|"nextPage"|"continuous"|"evenPage"|"oddPage" (default "page")' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const kind = args.kind || 'page';
        if (kind === 'page') engine.insertPageBreak();
        else engine.insertSectionBreak(kind);
        return { kind };
      },
    },
    {
      id: 'insert.hyperlink',
      group: 'insert',
      summary: 'Add or remove a hyperlink on the current selection or matched text.',
      args: { url: 'string? (required unless remove: true)', text: 'string?', remove: 'boolean?', match: 'string?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        if (args.match) {
          const [[start, end]] = resolveTargets(engine, args);
          applySelection(engine, start, end);
        }
        if (args.remove) {
          engine.removeHyperlink();
          return { removed: true };
        }
        if (!args.url) throw new Error('insert.hyperlink requires { url: "https://...", text?: "..." }.');
        engine.setHyperlink(args.url, args.text);
        return { url: args.url };
      },
    },
    {
      id: 'insert.bookmark',
      group: 'insert',
      summary: 'Add, rename, remove, or navigate to a bookmark.',
      args: { action: '"add"|"rename"|"remove"|"goto" (required)', name: 'string?', id: 'string?' },
      run(args = {}) {
        const engine = requireEngine(ctx, { writable: args.action !== 'goto' });
        if (args.action === 'add') {
          if (!args.name) throw new Error('insert.bookmark(add) requires { action: "add", name: "..." }.');
          return { bookmark: engine.addBookmark(args.name) };
        }
        if (args.action === 'rename') {
          if (!args.id || !args.name) throw new Error('insert.bookmark(rename) requires { action: "rename", id, name }.');
          engine.renameBookmark(args.id, args.name);
          return { id: args.id, name: args.name };
        }
        if (args.action === 'remove') {
          if (!args.id) throw new Error('insert.bookmark(remove) requires { action: "remove", id }.');
          engine.removeBookmark(args.id);
          return { removed: args.id };
        }
        if (args.action === 'goto') {
          if (!args.id) throw new Error('insert.bookmark(goto) requires { action: "goto", id }.');
          engine.goToBookmark(args.id);
          return { id: args.id };
        }
        throw new Error('insert.bookmark requires action: "add" | "rename" | "remove" | "goto".');
      },
    },

    // ================= table.* =================
    {
      id: 'table.structure',
      group: 'table',
      summary: 'Insert or delete rows, columns, or the entire current table.',
      args: { action: '"insert_row"|"insert_column"|"delete_row"|"delete_column"|"delete_table" (required)' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        if (!engine.model.tableContext) throw new Error('Place the cursor inside a table first.');
        switch (args.action) {
          case 'insert_row': engine.insertTableRow(); break;
          case 'insert_column': engine.insertTableColumn(); break;
          case 'delete_row': engine.deleteTablePart('row'); break;
          case 'delete_column': engine.deleteTablePart('column'); break;
          case 'delete_table': engine.deleteTablePart('table'); break;
          default: throw new Error('table.structure requires action: "insert_row"|"insert_column"|"delete_row"|"delete_column"|"delete_table".');
        }
        return { action: args.action };
      },
    },
    {
      id: 'table.cells',
      group: 'table',
      summary: 'Merge/split table cells or set cell vertical alignment, shading, or borders.',
      args: { action: '"merge"|"merge_below"|"split"?', verticalAlign: '"top"|"center"|"bottom"|null?', shading: 'string? ("#RRGGBB"|"auto")', borders: 'object?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        if (!engine.model.tableContext) throw new Error('Place the cursor inside a table first.');
        if (args.action === 'merge') engine.mergeCells();
        else if (args.action === 'merge_below') engine.mergeCellBelow();
        else if (args.action === 'split') engine.splitCell();
        if (args.verticalAlign !== undefined) engine.setCellVerticalAlignment(args.verticalAlign);
        if (args.shading !== undefined) engine.setCellShading(toHexColor(args.shading, true));
        if (args.borders !== undefined) engine.setCellBorders(args.borders);
        return { ok: true };
      },
    },
    {
      id: 'table.properties',
      group: 'table',
      summary: 'Update table layout, alignment, column widths (cm), repeating header rows, row height (pt), or fit mode.',
      args: { layout: '"fixed"|"autofit"?', align: '"left"|"center"|"right"?', colWidthsCm: 'number[]?', headerRows: 'int?', rowHeightPt: 'number?', fit: '"page"|"contents"?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        if (!engine.model.tableContext) throw new Error('Place the cursor inside a table first.');
        const patch = {};
        if (args.layout) patch.layout = args.layout;
        if (args.align) patch.alignment = args.align;
        if (Array.isArray(args.colWidthsCm)) patch.columns = args.colWidthsCm.map(cmToTwips);
        if (Object.keys(patch).length) engine.setTableProperties(patch);
        if (args.fit) engine.fitTable(args.fit);
        if (Number.isInteger(args.headerRows)) engine.setTableHeaderRows(args.headerRows);
        if (args.rowHeightPt !== undefined) engine.setTableRowHeight(ptToTwips(args.rowHeightPt));
        return { ok: true };
      },
    },
    {
      id: 'table.navigate',
      group: 'table',
      summary: 'Move cursor to next (+1) or previous (-1) table cell.',
      args: { direction: '1 | -1 (default 1)' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        engine.tabCell(args.direction === -1 ? -1 : 1);
        return { range: engine.model.range };
      },
    },

    // ================= layout.* =================
    {
      id: 'layout.page_setup',
      group: 'layout',
      summary: 'Configure page orientation, paper size (cm), margins (cm), and column count.',
      args: {
        orientation: '"portrait"|"landscape"?',
        widthCm: 'number?',
        heightCm: 'number?',
        marginTopCm: 'number?',
        marginBottomCm: 'number?',
        marginLeftCm: 'number?',
        marginRightCm: 'number?',
        columns: 'int 1..4?',
        scope: '"section"|"whole"?',
      },
      run(args = {}) {
        const engine = requireEngine(ctx);
        const patch = {};
        if (args.orientation) patch.orientation = args.orientation;
        if (args.widthCm !== undefined) patch.width = cmToTwips(args.widthCm);
        if (args.heightCm !== undefined) patch.height = cmToTwips(args.heightCm);
        if (args.marginTopCm !== undefined) patch.marginTop = cmToTwips(args.marginTopCm);
        if (args.marginBottomCm !== undefined) patch.marginBottom = cmToTwips(args.marginBottomCm);
        if (args.marginLeftCm !== undefined) patch.marginLeft = cmToTwips(args.marginLeftCm);
        if (args.marginRightCm !== undefined) patch.marginRight = cmToTwips(args.marginRightCm);
        if (Number.isInteger(args.columns)) patch.columns = { count: args.columns };
        if (!Object.keys(patch).length) {
          throw new Error('layout.page_setup requires at least one setting (e.g. orientation, marginTopCm, columns).');
        }
        const ok = engine.setPageSettings(patch, args.scope ? { scope: args.scope } : undefined);
        return { changed: Boolean(ok), applied: Object.keys(patch) };
      },
    },
    {
      id: 'layout.header_footer',
      group: 'layout',
      summary: 'Configure header/footer options such as different first page, odd/even pages, or page numbering.',
      args: { section: 'int?', firstPageDifferent: 'boolean?', evenAndOdd: 'boolean?', pageNumbering: 'object?' },
      run(args = {}) {
        const engine = requireEngine(ctx);
        engine.setStoryOptions(args);
        return { ok: true };
      },
    },

    // ================= view.* =================
    {
      id: 'view.zoom',
      group: 'view',
      summary: 'Set editor zoom factor (0.1 to 2.0, where 1.0 is 100%).',
      args: { zoom: 'number 0.1..2.0 (required)' },
      run(args = {}) {
        const engine = requireEngine(ctx, { writable: false });
        const zoom = Number(args.zoom);
        if (!Number.isFinite(zoom)) throw new Error('view.zoom requires { zoom: 0.1..2.0 }.');
        engine.setZoom(zoom);
        return { zoom: engine.zoom };
      },
    },
    {
      id: 'view.mode',
      group: 'view',
      summary: 'Switch document view mode ("print" or "web"), dark page, or view-only mode.',
      args: { view: '"print"|"web"?', darkPage: 'boolean?', viewOnly: 'boolean?' },
      run(args = {}) {
        const engine = requireEngine(ctx, { writable: false });
        if (args.view) engine.setView(args.view);
        if (args.darkPage !== undefined) engine.setDarkPage(Boolean(args.darkPage));
        if (args.viewOnly !== undefined) engine.setViewOnly(Boolean(args.viewOnly));
        return { view: engine.view };
      },
    },
  ];

  const byId = new Map(defs.map((d) => [d.id, d]));

  function commands(query) {
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q) {
      const grouped = new Map();
      for (const d of defs) {
        if (!grouped.has(d.group)) grouped.set(d.group, []);
        grouped.get(d.group).push(d.id);
      }
      return {
        total: defs.length,
        groups: [...grouped.entries()].map(([group, ids]) => ({ group, count: ids.length, commands: ids })),
        hint: 'Call app.commands("all"), app.commands("format,insert,table"), or app.commands("<keyword>") for parameter schemas, then app.exec(id, args).',
      };
    }
    if (q === 'all' || q === '*') {
      return {
        query: q,
        count: defs.length,
        commands: defs.map(({ id, group, summary, args }) => ({ id, group, summary, args })),
      };
    }
    const multi = q.includes(',') ? q.split(',').map((s) => s.trim()).filter(Boolean) : null;
    if (multi && multi.every((g) => defs.some((d) => d.group === g))) {
      const set = new Set(multi);
      const list = defs.filter((d) => set.has(d.group));
      return {
        query: q,
        count: list.length,
        commands: list.map(({ id, group, summary, args }) => ({ id, group, summary, args })),
      };
    }
    const exactGroup = defs.filter((d) => d.group === q);
    const matches = exactGroup.length
      ? exactGroup
      : defs.filter(
          (d) =>
            d.id.toLowerCase().includes(q) ||
            d.group.toLowerCase().includes(q) ||
            d.summary.toLowerCase().includes(q) ||
            Object.keys(d.args).some((k) => k.toLowerCase().includes(q)),
        );
    return {
      query: q,
      count: matches.length,
      commands: matches.map(({ id, group, summary, args }) => ({ id, group, summary, args })),
    };
  }

  async function exec(id, args = {}) {
    const cmd = byId.get(id);
    if (!cmd) {
      const groups = [...new Set(defs.map((d) => d.group))].join(', ');
      const suggestions = defs
        .filter((d) => id && (d.id.includes(String(id).toLowerCase()) || d.group === String(id).split('.')[0]))
        .slice(0, 6)
        .map((d) => d.id);
      throw new Error(
        `Unknown command "${id}". ${suggestions.length ? `Did you mean: ${suggestions.join(', ')}? ` : ''}Available groups: ${groups}. Call app.commands("<keyword>") to search.`,
      );
    }
    const result = await cmd.run(args || {});
    return { ok: true, id, ...(result && typeof result === 'object' ? result : { value: result }) };
  }

  return { commands, exec, defs };
}
