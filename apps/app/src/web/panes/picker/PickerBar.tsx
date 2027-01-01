import { keyLabelOf } from '@visor/shared/navigation/keybindings';
import type { PaneAxis, PaneNode } from '@visor/shared/panes/pane-tree';
import { useRegisteredCommands } from '@visor/ui/commands/registry';
import { isMac } from '@visor/ui/keys/keymap';
import { Button } from 'react-aria-components';

import { cancel } from '../stage/actions';
import { usePaneWindow } from '../window/pane-window';

const SPLITS = { row: 'panes.split-right', column: 'panes.split-down' };

const axisAround = (node: PaneNode, id: string): PaneAxis | undefined => {
  if (typeof node === 'string') return undefined;

  return node.children.includes(id)
    ? node.axis
    : node.children.map((child) => axisAround(child, id)).find(Boolean);
};

export const PickerBar = ({ id }: { id: string }) => {
  const from = usePaneWindow(({ split }) => {
    if (split?.picking === id) return 'panes.change-content';

    const content = split?.contents[id];

    const axis =
      split && content?.kind === 'empty' && content.before && axisAround(split.layout.root, id);

    return axis && SPLITS[axis];
  });

  const origin = useRegisteredCommands()
    .filter((command) => command.palette !== false)
    .find(({ id }) => id === from);

  if (!origin) return null;

  const { icon: Icon, label } = origin;

  return (
    <footer className="pane-picker-bar">
      <Icon size={16} aria-hidden="true" />
      <span>{label}</span>
      <span className="pane-picker-hint">
        Open <kbd>{keyLabelOf('Enter', isMac())}</kbd>
      </span>
      <Button className="pane-picker-hint" onPress={() => cancel(id)}>
        Cancel <kbd>{keyLabelOf('Escape', isMac())}</kbd>
      </Button>
    </footer>
  );
};
