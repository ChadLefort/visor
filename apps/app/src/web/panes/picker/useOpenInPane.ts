import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { Columns2 } from 'lucide-react';

import { useConversationPage } from '~/web/router/workspace-state';

import { panes } from '../window/load-stage';
import { useCanSplit } from '../window/pane-window';

export const useOpenInPane = () => {
  const allowed = useCanSplit();
  const pageOf = useConversationPage();

  return (key: string): ContextMenuItem | undefined =>
    allowed
      ? {
          id: 'open-pane',
          label: 'Open in new pane',
          icon: Columns2,
          onAction: () => void panes().then((actions) => actions.openBeside(pageOf(key))),
        }
      : undefined;
};
