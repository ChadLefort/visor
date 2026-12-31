import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { X } from 'lucide-react';
import type { MouseEvent } from 'react';

import type { LinkedItem } from './linked-items';

export const useItemMenu = ({ menu = [], remove }: LinkedItem) => {
  const openMenu = useContextMenu();

  const sections: ContextMenuSections = [
    menu.filter((entry) => entry !== undefined),
    remove
      ? [{ id: 'remove', label: 'Remove link', icon: X, tone: 'danger', onAction: remove }]
      : [],
  ];

  if (!sections.some((section) => section.length > 0)) return {};

  return {
    'data-context-menu': true,
    onContextMenu: (event: MouseEvent) => openMenu?.(event, sections),
  };
};
