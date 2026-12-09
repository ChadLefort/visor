import type { Text } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';

import { hintLabel } from './hint-label';
import type { HintLabel } from './hint-label';
import { offsetOf } from './position';

/** A `kind` of 2 is a parameter's name, before its argument. */
export type InlayHint = {
  position: { line: number; character: number };
  label: HintLabel;
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
};

class HintWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  override eq(other: HintWidget) {
    return other.text === this.text;
  }

  override toDOM() {
    const dom = document.createElement('span');

    dom.className = 'cm-inlay-hint';
    dom.textContent = this.text;

    return dom;
  }
}

/** The server doesn't always list them in order. */
export const hintDecorations = (doc: Text, hints: readonly InlayHint[]) =>
  Decoration.set(
    hints.map((hint) => {
      const text = `${hint.paddingLeft ? ' ' : ''}${hintLabel(hint)}${hint.paddingRight ? ' ' : ''}`;

      return Decoration.widget({
        widget: new HintWidget(text),
        side: hint.kind === 2 ? -1 : 1,
      }).range(offsetOf(doc, hint.position));
    }),
    true,
  );
