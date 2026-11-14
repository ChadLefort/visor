import { expect, it } from 'bun:test';

import { markdown } from '@codemirror/lang-markdown';
import { EditorState, Text } from '@codemirror/state';

import { largerSpan, serverSpans, smallerSpan, type Span, syntaxSpans } from './selection-steps';

const TEXT = 'const total = sum(first, second);\n';

const place = (character: number, line = 0) => ({ line, character });

const sliced = (state: EditorState, spans: readonly Span[]) =>
  spans.map(({ from, to }) => state.sliceDoc(from, to));

it('reads a server’s answer from the smallest stretch out, with no repeats', () => {
  const doc = Text.of(TEXT.split('\n'));

  const spans = serverSpans(doc, {
    range: { start: place(14), end: place(17) },
    parent: {
      range: { start: place(14), end: place(17) },
      parent: { range: { start: place(14), end: place(32) } },
    },
  });

  expect(spans).toEqual([
    { from: 14, to: 17 },
    { from: 14, to: 32 },
  ]);
});

it('walks the syntax tree out from a position, from the word to the whole file', () => {
  const doc = 'Some **bold** words\n';
  const state = EditorState.create({ doc, extensions: markdown() });
  const at = doc.indexOf('bold');

  expect(sliced(state, syntaxSpans(state, { from: at, to: at }))).toEqual([
    'bold',
    '**bold**',
    'Some **bold** words',
    doc,
  ]);
});

it('still has the word and the whole file for a language with no tree', () => {
  const state = EditorState.create({ doc: TEXT });
  const at = TEXT.indexOf('first');

  expect(sliced(state, syntaxSpans(state, { from: at, to: at }))).toEqual(['first', TEXT]);
});

it('takes the next stretch that holds the selection going out, and within it going in', () => {
  const word = { from: 18, to: 23 };
  const call = { from: 14, to: 32 };
  const line = { from: 0, to: 33 };
  const spans = [word, call, line];

  expect(largerSpan(spans, { from: 20, to: 20 })).toEqual(word);
  expect(largerSpan(spans, word)).toEqual(call);
  expect(largerSpan(spans, line)).toBeUndefined();

  expect(smallerSpan(spans, line)).toEqual(call);
  expect(smallerSpan(spans, call)).toEqual(word);
  expect(smallerSpan(spans, word)).toBeUndefined();

  // Selected by hand, across what the tree knows about.
  expect(largerSpan(spans, { from: 15, to: 25 })).toEqual(call);
  expect(smallerSpan(spans, { from: 15, to: 25 })).toEqual(word);
});
