import { RangeSet, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension, Text } from '@codemirror/state';
import { EditorView, gutter, GutterMarker, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

import { readCodeHead } from '../queries';
import { findChanges, markLine } from './changes';
import type { FoundChange, GitChange } from './changes';
import { splitLines } from './lines';
import { gitPopup } from './popup';

const COMPARE_DELAY_MS = 200;
const HEAD_DELAY_MS = 150;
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

  for (const change of changes) {
    for (let line = markLine(change); line <= Math.max(change.last, markLine(change)); line += 1) {
      const { from } = doc.line(line);

      builder.add(from, from, markOf(change));
    }
  }

  return builder.finish();
};

type Compared = {
  head?: readonly string[];
  doc?: Text;
  changes: readonly FoundChange[];
  marks: RangeSet<GutterMarker>;
};

const NOTHING: Compared = { changes: [], marks: RangeSet.of<GutterMarker>([]) };

const changesBetween = (head: readonly string[] | undefined, doc: Text) =>
  head && doc.lines <= MAX_COMPARED_LINES ? findChanges(head, doc.toJSON()) : [];

const compare = (head: readonly string[] | undefined, doc: Text): Compared => {
  const changes = changesBetween(head, doc);

  return { head, doc, changes, marks: marksFor(doc, changes) };
};

const setHead = StateEffect.define<readonly string[] | undefined>();
const compareAgain = StateEffect.define();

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

export const changesIn = (state: EditorState) => {
  const { head, doc, changes } = state.field(compared);

  return doc === state.doc ? changes : changesBetween(head, state.doc);
};

export const hasHead = (state: EditorState) => Boolean(state.field(compared).head);

type HeadLoader = () => Promise<void>;

const loaders = new WeakMap<EditorView, { load: HeadLoader; loading?: Promise<void> }>();

export const refreshHead = (view: EditorView | undefined) => {
  const loader = view && loaders.get(view);

  if (loader) loader.loading = loader.load();
};

export const followHead = (view: EditorView, directory: string, path: string) => {
  let asking: AbortController | undefined;

  const load: HeadLoader = async () => {
    clearTimeout(timer);
    asking?.abort();

    const controller = new AbortController();

    asking = controller;

    const head = await readCodeHead(directory, path, controller.signal).catch(() => undefined);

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

export const settledChanges = async (view: EditorView) => {
  const loader = loaders.get(view);

  if (loader) await (loader.loading ??= loader.load());

  return view.dom.isConnected ? changesIn(view.state) : [];
};
