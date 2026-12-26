import { definition } from '@visor/shared/navigation/keybindings';
import { runCommand, useRegisteredCommands } from '@visor/ui/commands/registry';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls/controls';
import { keyLabel } from '@visor/ui/keys/keymap';
import { Plus } from 'lucide-react';

import { useCanSplit } from './pane-window';

const MENU = [['panes.split-right', 'panes.split-down'], ['panes.new-tab']] as const;

export const NewPaneButton = () => {
  const allowed = useCanSplit();
  const commands = useRegisteredCommands();
  const openMenu = useContextMenu();

  if (!allowed) return null;

  const menu = MENU.map((section) =>
    section.map((action) => ({
      id: action,
      label: definition(action).label,
      icon: commands.find(({ id }) => id === action)?.icon,
      shortcut: keyLabel(action),
      onAction: () => runCommand(action),
    })),
  );

  return (
    <IconButton
      label="New pane"
      data-context-menu
      onPress={() => runCommand('panes.new-pane')}
      onContextMenu={(event) => openMenu?.(event, menu)}
    >
      <Plus size={18} />
    </IconButton>
  );
};
