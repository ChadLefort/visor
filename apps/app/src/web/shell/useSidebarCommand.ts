import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { useCommands } from '@visor/ui/commands/registry';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { PanelLeft } from 'lucide-react';

import type { useSidebarLayout } from './useSidebarLayout';

export const useSidebarCommand = (
  layout: ReturnType<typeof useSidebarLayout>,
  toggleTickets?: () => void,
) => {
  // A phone's sidebar is a sheet, so there's no sidebar to collapse; the tickets sheet still opens.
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
            // Focus mode swaps the sidebar for the tickets sheet.
            run: toggleTickets ?? layout.toggle,
          },
        ],
  );
};
