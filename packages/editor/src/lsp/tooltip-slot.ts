import { StateEffect, StateField } from '@codemirror/state';
import type { Transaction } from '@codemirror/state';
import { showTooltip } from '@codemirror/view';
import type { EditorView, Tooltip } from '@codemirror/view';

export const tooltipSlot = (keep: (tip: Tooltip, transaction: Transaction) => Tooltip | null) => {
  const set = StateEffect.define<Tooltip | null>();

  const field = StateField.define<Tooltip | null>({
    create: () => null,
    update: (tip, transaction) => {
      for (const effect of transaction.effects) {
        if (effect.is(set)) return effect.value;
      }

      return tip && keep(tip, transaction);
    },
    provide: (slot) => showTooltip.from(slot),
  });

  const close = (view: EditorView) => {
    if (!view.state.field(field, false)) return false;

    view.dispatch({ effects: set.of(null) });

    return true;
  };

  return { field, set, close };
};

export const closeOnMove = (tip: Tooltip, transaction: Transaction) =>
  transaction.docChanged || transaction.selection ? null : tip;
