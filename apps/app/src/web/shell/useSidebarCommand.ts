import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { useCommands } from '@visor/ui/commands/registry';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { PanelLeft } from 'lucide-react';

import type { useSidebarLayout } from './useSidebarLayout';

export const useSidebarCommand = (
  layout: ReturnType<typeof useSidebarLayout>,
  toggleTickets?: () => void,
) => {
  const hidden = useIsMobile() && !toggleTickets;

  useCommands(
    hidden
      ? []
      : [
          {
            id: SHELL_COMMANDS.sidebar.id,
            label: toggleTickets
              ? 'Toggle tickets'
              : layout.collapsed
                ? 'Show sidebar'
                : 'Collapse sidebar',
            icon: PanelLeft,
            keys: 'app.sidebar',
            run: toggleTickets ?? layout.toggle,
          },
        ],
  );
};
