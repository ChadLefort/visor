import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import type { FC, ReactNode } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

type SectionsMenuProps = {
  /** The button that opens it. */
  children: ReactNode;
  /** The menu's name, and the title of the sheet it is on a phone. */
  label: string;
  sections: ContextMenuSections;
  popoverClassName: string;
  onOpenChange?: (open: boolean) => void;
};

/** The items of a row's right-click menu from a button, for touch and the keyboard. */
export const SectionsMenu: FC<SectionsMenuProps> = ({
  children,
  label,
  sections,
  popoverClassName,
  onOpenChange,
}) => {
  const items = sections.flat().filter((item) => item !== false && item !== undefined);

  return (
    <MenuTrigger onOpenChange={onOpenChange}>
      {children}
      <ResponsivePopover title={label} className={popoverClassName} placement="bottom end">
        <Menu aria-label={label} className="run-actions-menu">
          {items.map(({ id, label: text, icon: Icon, tone, onAction }) => (
            <MenuItem key={id} id={id} textValue={text} onAction={onAction} data-tone={tone}>
              {Icon && <Icon size={16} aria-hidden="true" />}
              <Text slot="label">{text}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
