import type { Text } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import type { InlayHint } from 'vscode-languageserver-protocol';

import { hintLabel } from './hint-label';
import { offsetOf } from './position';

const PARAMETER_KIND = 2;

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
        side: hint.kind === PARAMETER_KIND ? -1 : 1,
      }).range(offsetOf(doc, hint.position));
    }),
    true,
  );
