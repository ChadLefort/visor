// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- The composer is on screen at once, so CodeMirror loads eagerly.
import { StateEffect, StateField } from '@codemirror/state';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- The composer is on screen at once, so CodeMirror loads eagerly.
import { Decoration, EditorView } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { dictatedInto } from '@visor/shared/speech/dictation';

const reveal = StateEffect.define<{ from: number; to: number }>();

// oxlint-disable-next-line visor/comments -- matches DictationReveal.swift's unfold and stagger on iPhone
// The iPhone's reveal: over its unfold, each word starts a share of the way through.
const REVEAL_MS = 350;
const STAGGER = 0.4;

const wordsIn = (text: string, from: number) =>
  Array.from(text.matchAll(/\S+/g), (match) => ({
    from: from + match.index,
    to: from + match.index + match[0].length,
  }));

const revealing = (text: string, from: number) => {
  const words = wordsIn(text, from);
  const last = Math.max(1, words.length - 1);

  return Decoration.set(
    words.map((word, index) =>
      Decoration.mark({
        class: 'dictated-word',
        attributes: {
          style: `--word-delay: ${Math.round((REVEAL_MS * STAGGER * index) / last)}ms`,
        },
      }).range(word.from, word.to),
    ),
  );
};

// oxlint-disable-next-line visor/comments -- CodeMirror redraws lines, which would replay a CSS animation
// The words play in once; the next edit drops them, so a redraw never plays them again.
const revealed = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (words, transaction) => {
    const added = transaction.effects.find((effect) => effect.is(reveal));

    if (added?.is(reveal)) {
      const { from, to } = added.value;

      return revealing(transaction.state.sliceDoc(from, to), from);
    }

    return transaction.docChanged ? Decoration.none : words;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const dictatedReveal = revealed;

export const insertDictated = (view: EditorView, heard: string) => {
  const typed = view.state.doc.toString();
  const joined = dictatedInto(typed, heard);

  view.dispatch({
    changes: { from: typed.length, insert: joined.slice(typed.length) },
    selection: { anchor: joined.length },
    effects: reveal.of({ from: typed.length, to: joined.length }),
    scrollIntoView: true,
    userEvent: 'input.dictate',
  });
};
