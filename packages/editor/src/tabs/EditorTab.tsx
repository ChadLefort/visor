import { Button, IconButton } from '@visor/ui/controls';
import { GitBranch, X } from 'lucide-react';
import { type FC, type MouseEvent, useRef } from 'react';
import { isTextDropItem, useDrag, useDrop } from 'react-aria-components';

import { FileTypeIcon } from '../tree/FileTypeIcon';
import { isViewTab } from './view-tabs';

const TAB_TYPE = 'application/x-visor-code-tab';

// Touch has long press for the menu, which a drag would get in the way of.
const touchOnly = () => window.matchMedia('(pointer: coarse)').matches;

// Mouse only: `]B` and `[B` move tabs from the keyboard.
const useTabDrag = (path: string, onDrop: (dragged: string) => void) => {
  const row = useRef<HTMLLIElement>(null);

  const { dragProps, isDragging } = useDrag({
    isDisabled: touchOnly(),
    getItems: () => [{ [TAB_TYPE]: path }],
  });

  const { dropProps, isDropTarget } = useDrop({
    ref: row,
    getDropOperation: (types) => (types.has(TAB_TYPE) ? 'move' : 'cancel'),
    onDrop: async ({ items }) => {
      const [item] = items.filter(isTextDropItem);

      if (item?.types.has(TAB_TYPE)) onDrop(await item.getText(TAB_TYPE));
    },
  });

  return { row, isDragging, isDropTarget, dragProps, dropProps };
};

type EditorTabProps = {
  path: string;
  name?: string;
  /** The tooltip, when the path isn't what it should say. */
  title?: string;
  folder?: string;
  active: boolean;
  /** Showing in the other pane, with a split. */
  beside?: boolean;
  dirty: boolean;
  onOpen: () => void;
  onClose: () => void;
  onMenu: (event: MouseEvent) => void;
  /** Another tab dropped here, which takes this one's place. */
  onDrop: (dragged: string) => void;
};

type TabButtonProps = Pick<
  EditorTabProps,
  'path' | 'name' | 'title' | 'folder' | 'active' | 'dirty' | 'onOpen'
>;

const TabButton: FC<TabButtonProps> = ({ path, name, title, folder, active, dirty, onOpen }) => (
  <Button className="code-tab" aria-current={active ? 'page' : undefined} onPress={onOpen}>
    {isViewTab(path) ? <GitBranch size={14} aria-hidden="true" /> : <FileTypeIcon path={path} />}
    <span className="code-tab-name" title={title ?? path}>
      {name}
    </span>
    {folder && <small>{folder}</small>}
    {dirty && <span className="code-tab-dirty" role="img" aria-label="Unsaved" />}
  </Button>
);

export const EditorTab: FC<EditorTabProps> = ({ onClose, onMenu, onDrop, beside, ...tab }) => {
  const { row, isDragging, isDropTarget, dragProps, dropProps } = useTabDrag(tab.path, onDrop);

  return (
    <li
      {...dragProps}
      {...dropProps}
      ref={row}
      data-active={tab.active || undefined}
      data-beside={beside || undefined}
      data-dragging={isDragging || undefined}
      data-drop-target={isDropTarget || undefined}
      data-context-menu
      onContextMenu={onMenu}
      onAuxClick={(event) => {
        if (event.button === 1) onClose();
      }}
    >
      <TabButton {...tab} />
      <IconButton
        className="code-tab-close"
        label={`Close ${tab.name ?? tab.path}`}
        onPress={onClose}
      >
        <X size={14} />
      </IconButton>
    </li>
  );
};
