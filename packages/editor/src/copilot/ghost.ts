import {
  type EditorSelection,
  StateEffect,
  StateField,
  type Text,
  type Transaction,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { CopilotSuggestion } from '@visor/shared/code/copilot';

import { offsetOf } from '../lsp/position';

export type Ghost = {
  item: CopilotSuggestion;
  /** Where the suggestion's own text starts, which can be before the cursor. */
  from: number;
  /** The cursor, where the rest shows. */
  at: number;
  /** The end of what taking it replaces, past the cursor when it rewrites a closing bracket. */
  to: number;
  rest: string;
};

export const ghostFor = (doc: Text, item: CopilotSuggestion, head: number): Ghost | undefined => {
  const from = offsetOf(doc, item.range.start);
  const end = offsetOf(doc, item.range.end);

  if (from > head || end < head) return undefined;

  const text = item.insertText.replace(/\r\n?/g, '\n');
  const typed = doc.sliceString(from, head);

  if (!text.startsWith(typed)) return undefined;

  const after = doc.sliceString(head, end);
  const whole = text.slice(typed.length);
  const kept = after && whole.endsWith(after);
  const rest = kept ? whole.slice(0, -after.length) : whole;

  return rest ? { item, from, at: head, to: kept ? head : end, rest } : undefined;
};

export const cursorAt = (selection: EditorSelection, at: number) =>
  selection.ranges.length === 1 && selection.main.empty && selection.main.head === at;

export const showGhost = StateEffect.define<Ghost | null>();

const typedAlong = (ghost: Ghost, transaction: Transaction): Ghost | null => {
  const inserted: string[] = [];
  let elsewhere = false;

  transaction.changes.iterChanges((fromA, toA, _fromB, _toB, text) => {
    if (fromA !== ghost.at || toA !== fromA) elsewhere = true;
    else inserted.push(text.toString());
  });

  const [typed = ''] = inserted;
  const head = ghost.at + typed.length;

  if (elsewhere || inserted.length !== 1 || !typed || !ghost.rest.startsWith(typed)) return null;

  if (!cursorAt(transaction.newSelection, head) || typed === ghost.rest) return null;

  return {
    ...ghost,
    from: transaction.changes.mapPos(ghost.from, -1),
    at: head,
    to: transaction.changes.mapPos(ghost.to, 1),
    rest: ghost.rest.slice(typed.length),
  };
};

const nextGhost = (ghost: Ghost | null, transaction: Transaction): Ghost | null => {
  for (const effect of transaction.effects) if (effect.is(showGhost)) return effect.value;

  if (!ghost) return null;

  if (transaction.docChanged) return typedAlong(ghost, transaction);

  return transaction.selection && !cursorAt(transaction.newSelection, ghost.at) ? null : ghost;
};

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  override eq(other: GhostWidget) {
    return other.text === this.text;
  }

  override toDOM() {
    const dom = document.createElement('span');

    dom.className = 'cm-copilot-ghost';
    dom.textContent = this.text;
    dom.setAttribute('aria-hidden', 'true');

    return dom;
  }
}

export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update: nextGhost,
  provide: (field) =>
    EditorView.decorations.from(field, (ghost) =>
      ghost
        ? Decoration.set([
            Decoration.widget({ widget: new GhostWidget(ghost.rest), side: 1 }).range(ghost.at),
          ])
        : Decoration.none,
    ),
});

export const nextWord = (rest: string) =>
  /^\s*[\p{L}\p{N}_$]+|^\s*[^\s\p{L}\p{N}_$]+|^\s+/u.exec(rest)?.[0] ?? rest;
