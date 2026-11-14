import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';

import { offsetOf } from '../lsp/position';

/** A stretch of the document that makes sense to select. */
export type Span = { from: number; to: number };

type Place = { line: number; character: number };

/** What a server answers: the smallest stretch, and each larger one around it in turn. */
export type ServerRange = {
  range: { start: Place; end: Place };
  parent?: ServerRange;
};

const size = ({ from, to }: Span) => to - from;

const contains = (outer: Span, inner: Span) => outer.from <= inner.from && outer.to >= inner.to;

const smallestFirst = (spans: readonly Span[]) => {
  const unique = new Map(spans.map((span) => [`${span.from}:${span.to}`, span]));

  return [...unique.values()].filter((span) => size(span) > 0).sort((a, b) => size(a) - size(b));
};

/** A server's answer, smallest first. */
export const serverSpans = (doc: Text, first: ServerRange) => {
  const spans: Span[] = [];

  for (let step: ServerRange | undefined = first; step; step = step.parent)
    spans.push({ from: offsetOf(doc, step.range.start), to: offsetOf(doc, step.range.end) });

  return smallestFirst(spans);
};

// A bit of time to parse further than what's showing, and what's there if that's not enough.
const PARSE_MS = 50;

/** The same from the language's syntax tree, with the word first and the whole file last. */
export const syntaxSpans = (state: EditorState, { from, to }: Span) => {
  const tree = ensureSyntaxTree(state, to, PARSE_MS) ?? syntaxTree(state);
  const word = from === to ? state.wordAt(from) : null;
  const spans: Span[] = word ? [{ from: word.from, to: word.to }] : [];

  for (let node = tree.resolveInner(from, 1); ; node = node.parent) {
    spans.push({ from: node.from, to: node.to });

    if (!node.parent) break;
  }

  spans.push({ from: 0, to: state.doc.length });

  return smallestFirst(spans);
};

export const largerSpan = (spans: readonly Span[], selected: Span) =>
  spans.find((span) => contains(span, selected) && size(span) > size(selected));

export const smallerSpan = (spans: readonly Span[], selected: Span) =>
  spans.findLast((span) => contains(selected, span) && size(span) < size(selected));
