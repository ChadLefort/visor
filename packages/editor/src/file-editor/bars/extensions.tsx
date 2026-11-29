import { StateField } from '@codemirror/state';
import { showPanel } from '@codemirror/view';
import type { Command } from '@codemirror/view';

import { FindBar } from './FindBar';
import { showGotoLine } from './goto-line';
import { GotoLineBar } from './GotoLineBar';
import { reactBar } from './react-bar';

export const findBar = reactBar((view, source) => <FindBar view={view} source={source} />);

const gotoLineBar = reactBar((view, source) => <GotoLineBar view={view} source={source} />);

export const gotoLineField = StateField.define<boolean>({
  create: () => false,
  update: (open, transaction) =>
    transaction.effects.reduce(
      (next, effect) => (effect.is(showGotoLine) ? effect.value : next),
      open,
    ),
  provide: (field) => showPanel.from(field, (open) => (open ? gotoLineBar : null)),
});

export const openGotoLine: Command = (view) => {
  if (!view.state.field(gotoLineField, false)) view.dispatch({ effects: showGotoLine.of(true) });
  else {
    view.dom
      .querySelector<HTMLInputElement>('[data-file-bar] input[aria-label="Go to line"]')
      ?.select();
  }

  return true;
};
