import {
  type Extension,
  Facet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';

export type SyntaxRequest = { id: number; code: string; language: string; theme: SyntaxTheme };

export type SyntaxLine = [length: number, color: string][];

export type SyntaxResult = {
  id: number;
  foreground: string;
  lines: SyntaxLine[];
};

const DEBOUNCE_MS = 120;
// Each pause in typing sends this much again, so past it a big file stays plain.
const MAX_COLORED = 500_000;
const marks = new Map<string, Decoration>();

const mark = (color: string) => {
  let decoration = marks.get(color);

  if (!decoration) {
    decoration = Decoration.mark({ attributes: { style: `color:${color}` } });
    marks.set(color, decoration);
  }

  return decoration;
};

/** Shiki's runs as colors on the document. Text in the plain color needs no mark. */
export const syntaxDecorations = (doc: Text, lines: SyntaxLine[], foreground: string) => {
  const builder = new RangeSetBuilder<Decoration>();

  for (const [index, line] of lines.entries()) {
    if (index >= doc.lines) break;

    let at = doc.line(index + 1).from;

    for (const [length, color] of line) {
      if (length > 0 && color && color.toLowerCase() !== foreground.toLowerCase())
        builder.add(at, at + length, mark(color));

      at += length;
    }
  }

  return builder.finish();
};

const setColors = StateEffect.define<DecorationSet>();

// Between results the colors move with the text, so typing never flashes it plain.
const colors = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (value, transaction) =>
    transaction.effects.reduce(
      (current, effect) => (effect.is(setColors) ? effect.value : current),
      value.map(transaction.changes),
    ),
  provide: (field) => EditorView.decorations.from(field),
});

export type SyntaxSource = { language: string; theme: SyntaxTheme };

const source = Facet.define<SyntaxSource, SyntaxSource>({
  combine: (values) => values[0] ?? { language: 'text', theme: 'dark-plus' },
});

const pending = new Map<number, (result: SyntaxResult) => void>();
let worker: Worker | undefined;
let nextId = 0;

const startWorker = () => {
  const started = new Worker(new URL('./file-syntax.worker.ts', import.meta.url), {
    type: 'module',
  });

  started.onmessage = ({ data }: MessageEvent<SyntaxResult>) => {
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };

  return started;
};

const tokenize = (code: string, { language, theme }: SyntaxSource) => {
  const id = (nextId += 1);

  worker ??= startWorker();

  const running = worker;

  return new Promise<SyntaxResult>((resolve) => {
    pending.set(id, resolve);
    running.postMessage({ id, code, language, theme } satisfies SyntaxRequest);
  });
};

/** What goes to the worker: the whole file, or its start when it's big. */
export const coloredText = (doc: Text) => doc.sliceString(0, MAX_COLORED);

let painting = false;
let nextPaint: EditorView | undefined;

// A whole file can take a while, and each tab opened or pause in typing asks for one. Only the
// latest is worth doing next, so moving through tabs doesn't keep the one landed on waiting.
const paintWhenFree = async (view: EditorView) => {
  if (painting) {
    nextPaint = view;

    return;
  }

  painting = true;

  const { doc } = view.state;
  const result = await tokenize(coloredText(doc), view.state.facet(source));

  if (view.dom.isConnected) paint(view, doc, result);

  painting = false;

  const next = nextPaint;

  nextPaint = undefined;

  if (next?.dom.isConnected) void paintWhenFree(next);
};

const CODE_WAIT_MS = 200;

/**
 * Colors a code sample in place, as its file is colored. The worker may be busy with a whole file,
 * so past a moment it stays plain rather than holding up what it's in.
 */
export const colorCode = async (view: EditorView, code: Element, language?: string) => {
  const syntax = view.state.facet(source);
  const text = (code.textContent ?? '').replace(/\n$/, '');

  const result = await Promise.race([
    tokenize(text, { ...syntax, language: language ?? syntax.language }),
    new Promise<undefined>((resolve) => setTimeout(resolve, CODE_WAIT_MS)),
  ]);

  if (!result?.lines.length) return;

  const lines = text.split('\n');

  code.replaceChildren(
    ...result.lines.flatMap((runs, index) => {
      const line = lines[index] ?? '';
      let at = 0;

      const spans = runs.map(([length, color]) => {
        const span = document.createElement('span');

        span.textContent = line.slice(at, at + length);
        at += length;

        if (color && color.toLowerCase() !== result.foreground.toLowerCase())
          span.style.color = color;

        return span;
      });

      return index ? ['\n', ...spans] : spans;
    }),
  );
};

const paint = (view: EditorView, doc: Text, result: SyntaxResult) => {
  // A newer edit has its own request coming, and this one no longer lines up.
  if (view.state.doc !== doc) return;

  view.dom.style.setProperty('--file-editor-fg', result.foreground);
  view.dispatch({
    effects: setColors.of(syntaxDecorations(doc, result.lines, result.foreground)),
  });
};

const painter = ViewPlugin.fromClass(
  class {
    paintLater = new Debouncer(() => void paintWhenFree(this.view), { wait: 0 });

    constructor(readonly view: EditorView) {
      this.request(0);
    }

    update(update: ViewUpdate) {
      const changed = update.startState.facet(source) !== update.state.facet(source);

      if (update.docChanged || changed) this.request(changed ? 0 : DEBOUNCE_MS);
    }

    request(wait: number) {
      this.paintLater.setOptions({ wait });
      this.paintLater.maybeExecute();
    }

    destroy() {
      this.paintLater.cancel();
    }
  },
);

/** The same Shiki themes as diffs and the code view, off the main thread. */
export const fileSyntax = (value: SyntaxSource): Extension => [source.of(value), colors, painter];
