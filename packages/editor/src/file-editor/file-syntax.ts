import { Facet, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import type { Extension, Text } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeHighlight } from '@visor/shared/code/highlight';

export type SyntaxRequest = { id: number; code: string; language: string; theme: SyntaxTheme };

export type SyntaxLine = [length: number, color: string][];

export type SyntaxResult = {
  id: number;
  foreground: string;
  lines: SyntaxLine[];
};

export type SyntaxSeed = Pick<SyntaxResult, 'foreground' | 'lines'>;

export const seedOf = ({ colors, lines }: Pick<CodeHighlight, 'colors' | 'lines'>): SyntaxSeed => ({
  foreground: colors[0] ?? '',
  lines: lines.map((runs) =>
    runs.map(([length, color]): [number, string] => [length, colors[color] ?? '']),
  ),
});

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

export const syntaxDecorations = (doc: Text, lines: SyntaxLine[], foreground: string) => {
  const builder = new RangeSetBuilder<Decoration>();

  for (const [index, line] of lines.entries()) {
    if (index >= doc.lines) break;

    const { from, to } = doc.line(index + 1);
    let at = from;

    // Runs that don't fit the line, like a Windows line's \r, stop at its end.
    for (const [length, color] of line) {
      const end = Math.min(at + length, to);

      if (end > at && color && color.toLowerCase() !== foreground.toLowerCase()) {
        builder.add(at, end, mark(color));
      }

      at = end;
    }
  }

  return builder.finish();
};

const setColors = StateEffect.define<DecorationSet>();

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

export const colorCode = async (view: EditorView, code: Element, language?: string) => {
  const syntax = view.state.facet(source);
  const text = (code.textContent ?? '').replace(/\n$/, '');

  const result = await Promise.race([
    tokenize(text, { ...syntax, language: language ?? syntax.language }),
    new Promise<undefined>((resolve) => {
      setTimeout(resolve, CODE_WAIT_MS);
    }),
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

        if (color && color.toLowerCase() !== result.foreground.toLowerCase()) {
          span.style.color = color;
        }

        return span;
      });

      return index ? ['\n', ...spans] : spans;
    }),
  );
};

const paint = (view: EditorView, doc: Text, result: SyntaxResult) => {
  if (view.state.doc !== doc) return;

  view.dom.style.setProperty('--file-editor-fg', result.foreground);
  view.dispatch({
    effects: setColors.of(syntaxDecorations(doc, result.lines, result.foreground)),
  });
};

const painterFor = (seed?: SyntaxSeed) =>
  ViewPlugin.fromClass(
    class {
      paintLater = new Debouncer(() => void paintWhenFree(this.view), { wait: 0 });

      constructor(readonly view: EditorView) {
        if (seed) view.dom.style.setProperty('--file-editor-fg', seed.foreground);
        else this.request(0);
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

const painter = painterFor();

export const fileSyntax = (value: SyntaxSource, seed?: SyntaxSeed): Extension =>
  seed
    ? [
        source.of(value),
        colors.init((state) => syntaxDecorations(state.doc, seed.lines, seed.foreground)),
        painterFor(seed),
      ]
    : [source.of(value), colors, painter];
