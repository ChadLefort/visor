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

/** A suggestion showing at the cursor, as dim text the owner can take or type over. */
export type Ghost = {
  item: CopilotSuggestion;
  /** Where the suggestion's own text starts, which can be before the cursor. */
  from: number;
  /** The cursor, where the rest shows. */
  at: number;
  /** The end of what taking it replaces, past the cursor when it rewrites a closing bracket. */
  to: number;
  /** What's still to come of it. */
  rest: string;
};

/**
 * The suggestion as it'd show with the cursor at `head`, or nothing if the file already has it all
 * or has gone another way. What it ends with that's already after the cursor isn't shown twice.
 */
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

/** Whether the selection is one plain cursor at `at`, the only place a suggestion can show. */
export const cursorAt = (selection: EditorSelection, at: number) =>
  selection.ranges.length === 1 && selection.main.empty && selection.main.head === at;

/** Shows a suggestion, or with `null` takes it away. */
export const showGhost = StateEffect.define<Ghost | null>();

// Typing what it says keeps the rest of it, as VS Code does. Anything else takes it away.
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

/** The suggestion's next word, with the space before it, as `Alt+→` takes in VS Code. */
export const nextWord = (rest: string) =>
  /^\s*[\p{L}\p{N}_$]+|^\s*[^\s\p{L}\p{N}_$]+|^\s+/u.exec(rest)?.[0] ?? rest;
