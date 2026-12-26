import { TerminalShell } from '~/web/terminal/TerminalPanel';

import { ended } from '../stage/actions';
import { usePaneWindow } from '../window/pane-window';

import './assets/pane-terminal.css';

type PaneTerminalProps = { id: string; shell: string };

export const PaneTerminal = ({ id, shell }: PaneTerminalProps) => {
  const focused = usePaneWindow(({ split }) => split?.layout.focused === id);

  return <TerminalShell id={shell} takeFocus={focused} onExit={() => ended(id)} />;
};
