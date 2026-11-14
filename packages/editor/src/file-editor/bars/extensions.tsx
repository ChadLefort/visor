import { StateField } from '@codemirror/state';
import { type Command, showPanel } from '@codemirror/view';

import { FindBar } from './FindBar';
import { showGotoLine } from './goto-line';
import { GotoLineBar } from './GotoLineBar';
import { reactBar } from './react-bar';

/** CodeMirror's find panel, as the find bar. */
export const findBar = reactBar((view, source) => <FindBar view={view} source={source} />);

const gotoLineBar = reactBar((view, source) => <GotoLineBar view={view} source={source} />);

/** Whether Go to line is showing, and the bar while it is. */
export const gotoLineField = StateField.define<boolean>({
  create: () => false,
  update: (open, transaction) =>
    transaction.effects.reduce(
      (next, effect) => (effect.is(showGotoLine) ? effect.value : next),
      open,
    ),
  provide: (field) => showPanel.from(field, (open) => (open ? gotoLineBar : null)),
});

/** Opens Go to line, or takes focus back to its field when it's already open. */
export const openGotoLine: Command = (view) => {
  if (!view.state.field(gotoLineField, false)) view.dispatch({ effects: showGotoLine.of(true) });
  else
    view.dom
      .querySelector<HTMLInputElement>('[data-file-bar] input[aria-label="Go to line"]')
      ?.select();

  return true;
};
