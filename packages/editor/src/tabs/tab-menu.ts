import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { Copy, ListTree, ListX, X } from 'lucide-react';

import { copyPath } from '../tree/paths';

type TabMenuActions = {
  close: (path: string) => void;
  closeSaved: (paths: string[]) => void;
  onReveal: (path: string) => void;
};

/** What right-clicking a tab offers, for that tab, whichever one is showing. */
export const tabMenu = (
  paths: string[],
  path: string,
  { close, closeSaved, onReveal }: TabMenuActions,
): ContextMenuSections => {
  const at = paths.indexOf(path);
  const left = paths.slice(0, at);
  const right = paths.slice(at + 1);

  const closing = (id: string, label: string, gone: string[]) => ({
    id,
    label,
    icon: ListX,
    isDisabled: !gone.length,
    onAction: () => closeSaved(gone),
  });

  return [
    [
      { id: 'close', label: 'Close', icon: X, onAction: () => close(path) },
      closing('close-others', 'Close others', [...left, ...right]),
      closing('close-left', 'Close to the left', left),
      closing('close-right', 'Close to the right', right),
    ],
    [
      { id: 'copy-path', label: 'Copy path', icon: Copy, onAction: () => copyPath(path) },
      { id: 'reveal', label: 'Reveal in tree', icon: ListTree, onAction: () => onReveal(path) },
    ],
  ];
};
