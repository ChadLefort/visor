import { LSPPlugin } from '@codemirror/lsp-client';
import type { Text } from '@codemirror/state';
import { type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

import { outlineWanted, readOutline, setOutline, watchOutlineAsks } from '../symbols/outline-feed';
import { sameTrail, type SymbolNode, symbolTrail } from '../symbols/tree';
import { offsetOf } from './position';
import { type DocumentSymbol, isListed, requestDocumentSymbols } from './symbols';

const METHOD = 6;
const PROPERTY = 7;
const FIELD = 8;
const CONSTRUCTOR = 9;
const FUNCTION = 12;
const VARIABLE = 13;
const CONSTANT = 14;

// What a function looks like as a value: most functions, in code written with arrows, which the
// server only knows as variables or properties.
const FUNCTION_VALUE =
  '(?:async\\s+)?(?:function\\b|(?:<[^>]*>\\s*)?\\([^)]*\\)\\s*(?::[^=]*?)?=>|[\\w$]+\\s*=>)';

// After a name, past any type. A type can hold an arrow too, so only `=` starts a variable's value.
const ASSIGNED = new RegExp(`^\\s*(?::[\\s\\S]*?)?=\\s*${FUNCTION_VALUE}`);
const KEYED = new RegExp(`^\\s*:\\s*${FUNCTION_VALUE}`);

// Enough text to see past a type or parameters.
const VALUE_TEXT = 400;

const holdsFunction = (doc: Text, { kind, selectionRange, range }: DocumentSymbol) => {
  const isProperty = kind === PROPERTY || kind === FIELD;

  if (!isProperty && kind !== VARIABLE && kind !== CONSTANT) return false;

  const from = offsetOf(doc, selectionRange.end);
  const value = doc.sliceString(from, Math.min(offsetOf(doc, range.end), from + VALUE_TEXT));

  return ASSIGNED.test(value) || (isProperty && KEYED.test(value));
};

const FUNCTIONS = new Set([METHOD, CONSTRUCTOR, FUNCTION]);

// The kind to show it as, if it's one to show. Keys in an object made inside a function are that
// function's locals as much as any variable is, unless they're functions themselves.
const shownKind = (doc: Text, symbol: DocumentSymbol, place: TreePlace) => {
  if (holdsFunction(doc, symbol)) return FUNCTION;

  const local = place.inFunction && (symbol.kind === PROPERTY || symbol.kind === FIELD);

  return local || !isListed(symbol, place.parent) ? undefined : symbol.kind;
};

// A variable's range starts at its name, and a method's after its indent. The cursor on `export
// const` or on that indent is in it too.
const DECLARES = /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:(?:const|let|var)\s+)?$/;

const startOf = (doc: Text, from: number) => {
  const line = doc.lineAt(from);

  return DECLARES.test(doc.sliceString(line.from, from)) ? line.from : from;
};

// Told apart by name, not place, so what's open stays open as lines come and go above it.
const idsAmong = (parent: string) => {
  const seen = new Map<string, number>();

  return (name: string, kind: number) => {
    const id = `${name}:${kind}`;
    const nth = seen.get(id) ?? 0;

    seen.set(id, nth + 1);

    return `${parent}/${id}:${nth}`;
  };
};

type TreePlace = { parent?: DocumentSymbol; id: string; inFunction: boolean };

/** The tree the panel and breadcrumbs show, which a function kept in a variable is part of. */
export const symbolTree = (
  doc: Text,
  symbols: readonly DocumentSymbol[],
  place: TreePlace = { id: '', inFunction: false },
): SymbolNode[] => {
  const idOf = idsAmong(place.id);

  return symbols.flatMap((symbol) => {
    const { name, range, selectionRange, children = [] } = symbol;
    const kind = selectionRange && shownKind(doc, symbol, place);

    if (!kind) return [];

    const id = idOf(name, kind);
    const inFunction = place.inFunction || FUNCTIONS.has(kind);

    return [
      {
        id,
        name,
        kind,
        line: selectionRange.start.line + 1,
        column: selectionRange.start.character + 1,
        from: startOf(doc, offsetOf(doc, range.start)),
        to: offsetOf(doc, range.end),
        children: symbolTree(doc, children, { parent: symbol, id, inFunction }),
      },
    ];
  });
};

let known = new WeakMap<Text, SymbolNode[]>();

/** After a restart, since an answer from a server that was confused could be wrong. */
export const forgetKnownSymbols = () => {
  known = new WeakMap();
};

// A pause in typing, about what the file's errors wait for. Opening a file goes a little sooner,
// though never during the switch itself.
const AFTER_EDIT_MS = 400;
const AFTER_OPEN_MS = 120;

// Of however many editors are showing, the panes follow one.
const isFollowed = (view: EditorView) => Boolean(readOutline().file?.isView(view));

const land = (view: EditorView, symbols: SymbolNode[]) =>
  setOutline({
    status: 'ready',
    symbols,
    trail: symbolTrail(symbols, view.state.selection.main.head),
  });

// The same document again, like coming back to a tab, needs nothing asked.
const askSymbols = async (view: EditorView, isHere: () => boolean) => {
  const { doc } = view.state;
  const seen = known.get(doc);

  if (seen) {
    land(view, seen);

    return;
  }

  const plugin = LSPPlugin.get(view);

  if (!plugin) return;

  // What's showing stays up while a change is being read.
  if (readOutline().status !== 'ready') setOutline({ status: 'waiting' });

  const found = await requestDocumentSymbols(plugin);

  if (!isHere() || !isFollowed(view) || !view.dom.isConnected || view.state.doc !== doc) return;

  if (!found.ok) {
    setOutline({ status: 'no-answer' });

    return;
  }

  const symbols = symbolTree(doc, found.value ?? []);

  known.set(doc, symbols);
  land(view, symbols);
};

const follow = (view: EditorView) => {
  if (!isFollowed(view)) return;

  const { symbols, trail } = readOutline();
  const next = symbolTrail(symbols, view.state.selection.main.head);

  if (!sameTrail(trail, next)) setOutline({ trail: next });
};

/** Keeps the panel and breadcrumbs' symbols current for as long as there's a server to ask. */
export const lspOutline = ViewPlugin.fromClass(
  class {
    askLater = new Debouncer(() => void askSymbols(this.view, () => this.here), { wait: 0 });
    here = true;
    stopWatching = watchOutlineAsks(() => {
      this.connect();
      this.schedule(0);
    });

    constructor(readonly view: EditorView) {
      this.connect();
      this.schedule(AFTER_OPEN_MS);
    }

    connect() {
      if (isFollowed(this.view) && !readOutline().connected) setOutline({ connected: true });
    }

    update({ docChanged, selectionSet }: ViewUpdate) {
      if (docChanged) this.schedule(AFTER_EDIT_MS);
      else if (selectionSet) follow(this.view);
    }

    schedule(wait: number) {
      this.askLater.cancel();

      if (!outlineWanted() || !isFollowed(this.view)) return;

      this.askLater.setOptions({ wait });
      this.askLater.maybeExecute();
    }

    destroy() {
      this.here = false;
      this.askLater.cancel();
      this.stopWatching();

      if (isFollowed(this.view)) setOutline({ connected: false, status: 'stopped' });
    }
  },
);
