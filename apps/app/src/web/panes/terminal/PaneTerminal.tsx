import { TerminalShell } from '~/web/terminal/TerminalPanel';

import { ended, revive } from '../stage/actions';
import { usePaneWindow } from '../window/pane-window';
import type { PaneContent } from '../window/pane-window';

import './assets/pane-terminal.css';

type PaneTerminalProps = { id: string; content: Extract<PaneContent, { kind: 'terminal' }> };

export const PaneTerminal = ({ id, content }: PaneTerminalProps) => {
  const focused = usePaneWindow(({ split }) => split?.layout.focused === id);

  return (
    <TerminalShell
      id={content.shell}
      takeFocus={focused}
      onExit={() => ended(id)}
      onLost={() => void revive(id, content)}
    />
  );
};
