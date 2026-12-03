import { Facet, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import type { ChangeSet, Extension, Text } from '@codemirror/state';
import { Decoration, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeHighlight } from '@visor/shared/code/highlight';

export type SyntaxEdit = {
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  newText: string;
};

export type CompactRun = [length: number, colorIndex: number];

export type SyntaxRequest =
  | {
      type: 'open';
      id: number;
      docId: number;
      code: string;
      language: string;
      theme: SyntaxTheme;
      startLine: number;
      endLine: number;
    }
  | {
      type: 'edit';
      id: number;
      docId: number;
      edits: SyntaxEdit[];
      startLine: number;
      endLine: number;
    }
  | {
      type: 'viewport';
      id: number;
      docId: number;
      startLine: number;
      endLine: number;
    }
  | { type: 'close'; docId: number }
  | { type: 'snippet'; id: number; code: string; language: string; theme: SyntaxTheme }
  | { type: 'html'; id: number; code: string; language: string; theme: SyntaxTheme }
  | { type: 'warm'; theme: SyntaxTheme };

export type SyntaxLine = [length: number, color: string][];

export type SyntaxLinesResult = {
  type: 'lines';
  id: number;
  foreground: string;
  colors: string[];
  startLine: number;
  lines: CompactRun[][];
};

export type SyntaxHtmlResult = {
  type: 'html';
  id: number;
  html: string;
};

export type SyntaxResult = SyntaxLinesResult | SyntaxHtmlResult;

export type SyntaxSeed = { foreground: string; lines: SyntaxLine[] };

export type SyntaxSource = { language: string; theme: SyntaxTheme };

const VIEWPORT_BUFFER = 60;
const MIN_WINDOW_LINES = 120;
const MAX_CACHED_LINES = 4000;
const CODE_WAIT_MS = 200;

export const seedOf = ({ colors, lines }: Pick<CodeHighlight, 'colors' | 'lines'>): SyntaxSeed => ({
  foreground: colors[0] ?? '',
  lines: lines.map((runs) =>
    runs.map(([length, color]): [number, string] => [length, colors[color] ?? '']),
  ),
});

const unpackLines = (colors: readonly string[], lines: readonly CompactRun[][]): SyntaxLine[] =>
  lines.map((runs) =>
    runs.map(([length, color]): [number, string] => [length, colors[color] ?? '']),
  );

const marks = new Map<string, Decoration>();

const mark = (color: string) => {
  let decoration = marks.get(color);

  if (!decoration) {
    decoration = Decoration.mark({ attributes: { style: `color:${color}` } });
    marks.set(color, decoration);
  }

  return decoration;
};

const addLineRuns = (
  builder: RangeSetBuilder<Decoration>,
  doc: Text,
  lineIndex: number,
  runs: SyntaxLine,
  foregroundLower: string,
) => {
  if (lineIndex < 0 || lineIndex >= doc.lines) {
    return;
  }

  const { from, to } = doc.line(lineIndex + 1);
  let at = from;

  // Runs that don't fit the line, like a Windows line's \r, stop at its end.
  for (const [length, color] of runs) {
    const end = Math.min(at + length, to);

    if (end > at && color && color.toLowerCase() !== foregroundLower) {
      builder.add(at, end, mark(color));
    }

    at = end;
  }
};

export const syntaxDecorations = (
  doc: Text,
  lines: SyntaxLine[],
  foreground: string,
  startLine = 0,
) => {
  const builder = new RangeSetBuilder<Decoration>();
  const foregroundLower = foreground.toLowerCase();

  for (const [offset, line] of lines.entries()) {
    const lineIndex = startLine + offset;

    if (lineIndex >= doc.lines) {
      break;
    }

    addLineRuns(builder, doc, lineIndex, line, foregroundLower);
  }

  return builder.finish();
};

export const changesToSyntaxEdits = (startDoc: Text, changes: ChangeSet): SyntaxEdit[] => {
  const edits: SyntaxEdit[] = [];

  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const start = startDoc.lineAt(fromA);
    const end = startDoc.lineAt(toA);

    edits.push({
      range: {
        start: { line: start.number - 1, character: fromA - start.from },
        end: { line: end.number - 1, character: toA - end.from },
      },
      newText: inserted.toString(),
    });
  });

  return edits;
};

type SyntaxCache = {
  foreground: string;
  lines: ReadonlyMap<number, SyntaxLine>;
};

const EMPTY_CACHE: SyntaxCache = { foreground: '', lines: new Map() };

type SyntaxUpdate = {
  foreground: string;
  startLine: number;
  lines: SyntaxLine[];
  replace: boolean;
};

const setSyntax = StateEffect.define<SyntaxUpdate>();

const cacheFromSeed = (seed: SyntaxSeed): SyntaxCache => {
  const lines = new Map<number, SyntaxLine>();

  for (const [index, runs] of seed.lines.entries()) {
    lines.set(index, runs);
  }

  return { foreground: seed.foreground, lines };
};

const mergeCache = (current: SyntaxCache, update: SyntaxUpdate): SyntaxCache => {
  const next = update.replace ? new Map<number, SyntaxLine>() : new Map(current.lines);

  if (!update.replace && next.size + update.lines.length > MAX_CACHED_LINES) {
    next.clear();
  }

  for (const [offset, runs] of update.lines.entries()) {
    next.set(update.startLine + offset, runs);
  }

  return { foreground: update.foreground || current.foreground, lines: next };
};

const syntaxCache = StateField.define<SyntaxCache>({
  create: () => EMPTY_CACHE,
  update: (value, transaction) => {
    let next = transaction.docChanged ? { foreground: value.foreground, lines: new Map() } : value;

    for (const effect of transaction.effects) {
      if (effect.is(setSyntax)) {
        next = mergeCache(next, effect.value);
      }
    }

    return next;
  },
});

export const syntaxSource = Facet.define<SyntaxSource, SyntaxSource>({
  combine: (values) => values[0] ?? { language: 'text', theme: 'dark-plus' },
});

const sameSource = (left: SyntaxSource, right: SyntaxSource) =>
  left.language === right.language && left.theme === right.theme;

const pending = new Map<number, (result: SyntaxResult) => void>();
let worker: Worker | undefined;
let workerEpoch = 0;
let nextId = 0;
let nextDocId = 0;

const resetWorker = () => {
  const failed = worker;

  worker = undefined;
  failed?.terminate();

  for (const [id, resolve] of pending) {
    pending.delete(id);
    resolve({ type: 'lines', id, foreground: '', colors: [], startLine: 0, lines: [] });
  }
};

const ensureWorker = () => {
  if (typeof Worker === 'undefined') {
    return undefined;
  }

  if (!worker) {
    workerEpoch += 1;

    const started = new Worker(new URL('./file-syntax.worker.ts', import.meta.url), {
      type: 'module',
    });

    started.onmessage = ({ data }: MessageEvent<SyntaxResult>) => {
      pending.get(data.id)?.(data);
      pending.delete(data.id);
    };
    started.onerror = () => {
      if (worker === started) {
        resetWorker();
      }
    };
    worker = started;
  }

  return worker;
};

const sendRequest = (
  build: (id: number) => SyntaxRequest,
  fallback: (id: number) => SyntaxResult,
): Promise<SyntaxResult> => {
  const running = ensureWorker();
  const id = (nextId += 1);

  if (!running) {
    return Promise.resolve(fallback(id));
  }

  return new Promise<SyntaxResult>((resolve) => {
    pending.set(id, resolve);
    running.postMessage(build(id));
  });
};

const emptyLines = (id: number, startLine = 0): SyntaxLinesResult => ({
  type: 'lines',
  id,
  foreground: '',
  colors: [],
  startLine,
  lines: [],
});

const requestLines = async (
  build: (id: number) => SyntaxRequest,
  startLine = 0,
): Promise<SyntaxLinesResult> => {
  const result = await sendRequest(build, (id) => emptyLines(id, startLine));

  return result.type === 'lines' ? result : emptyLines(result.id, startLine);
};

export const preloadSyntaxWorker = (theme: SyntaxTheme) => {
  ensureWorker()?.postMessage({ type: 'warm', theme } satisfies SyntaxRequest);
};

export const highlightHtmlInWorker = async (
  code: string,
  language: string,
  theme: SyntaxTheme,
): Promise<string> => {
  const result = await sendRequest(
    (id) => ({ type: 'html', id, code, language, theme }),
    (id) => ({ type: 'html', id, html: '' }),
  );

  return result.type === 'html' ? result.html : '';
};

const visibleLineSpan = (view: EditorView) => {
  const { doc } = view.state;
  const ranges = view.visibleRanges;

  if (!ranges.length) {
    return { startLine: 0, endLine: Math.min(doc.lines, MIN_WINDOW_LINES) };
  }

  const first = ranges[0];
  const last = ranges.at(-1);

  if (!first || !last) {
    return { startLine: 0, endLine: Math.min(doc.lines, MIN_WINDOW_LINES) };
  }

  const startLine = doc.lineAt(first.from).number - 1;
  const endLine = doc.lineAt(last.to).number;

  return { startLine, endLine };
};

const bufferedWindow = (view: EditorView) => {
  const total = view.state.doc.lines;
  const { startLine, endLine } = visibleLineSpan(view);
  const bufferedStart = Math.max(0, startLine - VIEWPORT_BUFFER);

  const bufferedEnd = Math.min(
    total,
    Math.max(endLine + VIEWPORT_BUFFER, bufferedStart + MIN_WINDOW_LINES),
  );

  return { startLine: bufferedStart, endLine: bufferedEnd };
};

const hasVisibleLines = (view: EditorView, cache: SyntaxCache) => {
  if (!view.state.doc.lines) {
    return true;
  }

  const { startLine, endLine } = visibleLineSpan(view);

  for (let line = startLine; line < endLine; line += 1) {
    if (!cache.lines.has(line)) {
      return false;
    }
  }

  return true;
};

const buildVisibleDecorations = (view: EditorView, cache: SyntaxCache): DecorationSet => {
  if (!cache.lines.size) {
    return Decoration.none;
  }

  const builder = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  const foregroundLower = cache.foreground.toLowerCase();
  let lastLine = -1;

  for (const { from, to } of view.visibleRanges) {
    const startLine = Math.max(lastLine + 1, doc.lineAt(from).number - 1);
    const endLine = doc.lineAt(to).number;

    for (let line = startLine; line < endLine; line += 1) {
      const runs = cache.lines.get(line);

      if (runs) {
        addLineRuns(builder, doc, line, runs, foregroundLower);
      }
    }

    lastLine = Math.max(lastLine, endLine - 1);
  }

  return builder.finish();
};

const syntaxPainter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    readonly docId = (nextDocId += 1);
    revision = 0;
    openedEpoch = 0;
    requestedRange?: { revision: number; startLine: number; endLine: number };

    constructor(readonly view: EditorView) {
      const cache = view.state.field(syntaxCache);

      if (cache.foreground) {
        view.dom.style.setProperty('--file-editor-fg', cache.foreground);
      }

      this.decorations = buildVisibleDecorations(view, cache);

      if (!hasVisibleLines(view, cache)) {
        queueMicrotask(() => {
          if (this.view.dom.isConnected && !this.isOpen()) {
            this.open();
          }
        });
      }
    }

    isOpen() {
      return this.openedEpoch !== 0 && this.openedEpoch === workerEpoch;
    }

    apply(result: SyntaxLinesResult, revision: number, replace: boolean) {
      if (!this.view.dom.isConnected || revision !== this.revision) {
        return;
      }

      if (result.foreground) {
        this.view.dom.style.setProperty('--file-editor-fg', result.foreground);
      }

      if (!result.lines.length && !result.foreground) {
        return;
      }

      this.view.dispatch({
        effects: setSyntax.of({
          foreground: result.foreground,
          startLine: result.startLine,
          lines: unpackLines(result.colors, result.lines),
          replace,
        }),
      });
    }

    open() {
      const revision = (this.revision += 1);
      const { language, theme } = this.view.state.facet(syntaxSource);
      const { startLine, endLine } = bufferedWindow(this.view);
      const code = this.view.state.doc.toString();

      this.requestedRange = { revision, startLine, endLine };
      ensureWorker();
      this.openedEpoch = workerEpoch;

      void requestLines(
        (id) => ({
          type: 'open',
          id,
          docId: this.docId,
          code,
          language,
          theme,
          startLine,
          endLine,
        }),
        startLine,
      ).then((result) => this.apply(result, revision, true));
    }

    edit(startDoc: Text, changes: ChangeSet) {
      if (!this.isOpen()) {
        this.open();

        return;
      }

      const edits = changesToSyntaxEdits(startDoc, changes);

      if (!edits.length) {
        return;
      }

      const revision = (this.revision += 1);
      const { startLine, endLine } = bufferedWindow(this.view);

      this.requestedRange = { revision, startLine, endLine };

      void requestLines(
        (id) => ({
          type: 'edit',
          id,
          docId: this.docId,
          edits,
          startLine,
          endLine,
        }),
        startLine,
      ).then((result) => this.apply(result, revision, true));
    }

    fetchViewport() {
      if (!this.isOpen()) {
        this.open();

        return;
      }

      const { startLine, endLine } = bufferedWindow(this.view);
      const pendingRange = this.requestedRange;

      if (
        pendingRange &&
        pendingRange.revision === this.revision &&
        pendingRange.startLine <= startLine &&
        pendingRange.endLine >= endLine
      ) {
        return;
      }

      const revision = this.revision;

      this.requestedRange = { revision, startLine, endLine };

      void requestLines(
        (id) => ({ type: 'viewport', id, docId: this.docId, startLine, endLine }),
        startLine,
      ).then((result) => this.apply(result, revision, false));
    }

    update(update: ViewUpdate) {
      const sourceChanged = !sameSource(
        update.startState.facet(syntaxSource),
        update.state.facet(syntaxSource),
      );

      const cache = update.state.field(syntaxCache);

      const syntaxApplied = update.transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(setSyntax)),
      );

      if (sourceChanged) {
        this.decorations = Decoration.none;
        this.open();

        return;
      }

      if (update.docChanged) {
        this.decorations = this.decorations.map(update.changes);
        this.edit(update.startState.doc, update.changes);

        return;
      }

      if (syntaxApplied || update.viewportChanged) {
        this.decorations = buildVisibleDecorations(update.view, cache);
      }

      if (update.viewportChanged && !hasVisibleLines(update.view, cache)) {
        this.fetchViewport();
      }
    }

    destroy() {
      this.revision += 1;

      if (this.isOpen()) {
        worker?.postMessage({ type: 'close', docId: this.docId } satisfies SyntaxRequest);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export const colorCode = async (view: EditorView, code: Element, language?: string) => {
  const syntax = view.state.facet(syntaxSource);
  const text = (code.textContent ?? '').replace(/\n$/, '');

  const result = await Promise.race([
    requestLines((id) => ({
      type: 'snippet',
      id,
      code: text,
      language: language ?? syntax.language,
      theme: syntax.theme,
    })),
    new Promise<undefined>((resolve) => {
      setTimeout(resolve, CODE_WAIT_MS);
    }),
  ]);

  if (!result?.lines.length) {
    return;
  }

  const lines = text.split('\n');
  const unpacked = unpackLines(result.colors, result.lines);
  const foregroundLower = result.foreground.toLowerCase();

  code.replaceChildren(
    ...unpacked.flatMap((runs, index) => {
      const line = lines[index] ?? '';
      let at = 0;

      const spans = runs.map(([length, color]) => {
        const span = document.createElement('span');

        span.textContent = line.slice(at, at + length);
        at += length;

        if (color && color.toLowerCase() !== foregroundLower) {
          span.style.color = color;
        }

        return span;
      });

      return index ? ['\n', ...spans] : spans;
    }),
  );
};

export const fileSyntax = (value: SyntaxSource, seed?: SyntaxSeed): Extension =>
  seed
    ? [syntaxSource.of(value), syntaxCache.init(() => cacheFromSeed(seed)), syntaxPainter]
    : [syntaxSource.of(value), syntaxCache, syntaxPainter];
