import {
  type EditorState,
  type Extension,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state';
import { EditorView, gutter, GutterMarker, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

import { readCodeHead } from '../queries';
import { findChanges, type GitChange, markLine } from './changes';
import { splitLines } from './lines';
import { gitPopup } from './popup';

// Long enough to sit out a burst of typing, and short enough to feel like it follows it.
const COMPARE_DELAY_MS = 200;
// A file passed through quickly never asks.
const HEAD_DELAY_MS = 150;
// A 2 MB file of very short lines, say, which nobody's reading by its gutter.
const MAX_COMPARED_LINES = 100_000;

class ChangeMark extends GutterMarker {
  override elementClass: string;

  constructor(elementClass: string) {
    super();
    this.elementClass = elementClass;
  }
}

const MARKS = {
  added: new ChangeMark('cm-git-added'),
  changed: new ChangeMark('cm-git-changed'),
  removed: new ChangeMark('cm-git-removed'),
};

// Nothing above the first line to sit under, so it goes along the line's top.
const REMOVED_AT_TOP = new ChangeMark('cm-git-removed-top');

const markOf = ({ kind, first }: GitChange) =>
  first === 1 && kind === 'removed' ? REMOVED_AT_TOP : MARKS[kind];

const marksFor = (doc: Text, changes: readonly GitChange[]) => {
  const builder = new RangeSetBuilder<GutterMarker>();

  for (const change of changes)
    for (let line = markLine(change); line <= Math.max(change.last, markLine(change)); line += 1) {
      const { from } = doc.line(line);

      builder.add(from, from, markOf(change));
    }

  return builder.finish();
};

type Compared = {
  /** HEAD's lines, once they're known and if Git has any. */
  head?: readonly string[];
  /** The document `changes` is true of. */
  doc?: Text;
  changes: readonly GitChange[];
  marks: RangeSet<GutterMarker>;
};

const NOTHING: Compared = { changes: [], marks: RangeSet.empty };

const changesBetween = (head: readonly string[] | undefined, doc: Text) =>
  head && doc.lines <= MAX_COMPARED_LINES ? findChanges(head, doc.toString().split('\n')) : [];

const compare = (head: readonly string[] | undefined, doc: Text): Compared => {
  const changes = changesBetween(head, doc);

  return { head, doc, changes, marks: marksFor(doc, changes) };
};

const setHead = StateEffect.define<readonly string[] | undefined>();
const compareAgain = StateEffect.define<null>();

// Between comparisons the marks just move with the text.
const compared = StateField.define<Compared>({
  create: () => NOTHING,
  update: (value, { effects, changes, docChanged, newDoc }) => {
    for (const effect of effects) {
      if (effect.is(setHead)) return compare(effect.value, newDoc);

      if (effect.is(compareAgain)) return compare(value.head, newDoc);
    }

    return docChanged ? { ...value, marks: value.marks.map(changes) } : value;
  },
});

const comparesAfterTyping = ViewPlugin.fromClass(
  class {
    compareLater = new Debouncer(() => this.view.dispatch({ effects: compareAgain.of(null) }), {
      wait: COMPARE_DELAY_MS,
    });

    constructor(readonly view: EditorView) {}

    update({ docChanged, state }: ViewUpdate) {
      if (docChanged && state.field(compared).head) this.compareLater.maybeExecute();
    }

    destroy() {
      this.compareLater.cancel();
    }
  },
);

const gitTheme = EditorView.theme({
  '.cm-git-gutter': { width: '6px' },
  '.cm-git-gutter .cm-gutterElement': { position: 'relative', padding: '0' },
  '.cm-git-added, .cm-git-changed': { borderLeft: '3px solid' },
  '.cm-git-added': { borderLeftColor: 'var(--git-added)' },
  '.cm-git-changed': { borderLeftColor: 'var(--git-modified)' },
  // As gitsigns has it, a mark on the line above where the lines were.
  '.cm-git-removed::before, .cm-git-removed-top::before': {
    content: '""',
    position: 'absolute',
    left: '0',
    width: '6px',
    height: '3px',
    backgroundColor: 'var(--git-deleted)',
  },
  '.cm-git-removed::before': { bottom: '0' },
  '.cm-git-removed-top::before': { top: '0' },
  '.cm-git-popup pre': {
    backgroundColor: 'color-mix(in srgb, var(--git-deleted) 12%, transparent)',
    borderRadius: 'var(--radius-sm)',
    padding: 'var(--space-1) var(--space-2)',
  },
  '.cm-git-popup .cm-git-blame-line': { color: 'var(--muted)' },
});

// After the line numbers, as LazyVim has it, where the hover plus just covers it on its own line.
export const gitChanges: Extension = [
  compared,
  comparesAfterTyping,
  gutter({
    class: 'cm-git-gutter',
    markers: (view) => view.state.field(compared).marks,
  }),
  gitPopup,
  gitTheme,
];

/** Where the file differs from HEAD right now, without waiting for the marks to catch up. */
export const changesIn = (state: EditorState) => {
  const { head, doc, changes } = state.field(compared);

  return doc === state.doc ? changes : changesBetween(head, state.doc);
};

export const hasHead = (state: EditorState) => Boolean(state.field(compared).head);

type HeadLoader = () => Promise<void>;

const loaders = new WeakMap<EditorView, { load: HeadLoader; loading?: Promise<void> }>();

/** Asks for HEAD's copy of the file again, as something's changed that could change it. */
export const refreshHead = (view: EditorView | undefined) => {
  const loader = view && loaders.get(view);

  if (loader) loader.loading = loader.load();
};

/** HEAD's copy of the file, off to the side of showing it. Returns what stops it. */
export const followHead = (view: EditorView, folder: string, path: string) => {
  let asking: AbortController | undefined;

  const load: HeadLoader = async () => {
    clearTimeout(timer);
    asking?.abort();

    const controller = new AbortController();

    asking = controller;

    // A failure just leaves the file with no marks, which is what it looks like without Git.
    const head = await readCodeHead(folder, path, controller.signal).catch(() => undefined);

    if (controller.signal.aborted) return;

    view.dispatch({
      effects: setHead.of(head && 'text' in head ? splitLines(head.text) : undefined),
    });
  };

  const timer = setTimeout(() => refreshHead(view), HEAD_DELAY_MS);

  loaders.set(view, { load });

  return () => {
    clearTimeout(timer);
    asking?.abort();
  };
};

/**
 * Where the file differs from HEAD, once the first answer's in, for a key that came before it.
 * Nothing if the file was left meanwhile, since there's no longer anything to act on.
 */
export const settledChanges = async (view: EditorView) => {
  const loader = loaders.get(view);

  if (loader) await (loader.loading ??= loader.load());

  return view.dom.isConnected ? changesIn(view.state) : [];
};
