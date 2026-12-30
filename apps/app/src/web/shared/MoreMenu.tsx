import { visibleSections } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Ellipsis } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Separator, Text } from 'react-aria-components';

import '~/web/runs/assets/toolbar.css';

type MoreMenuProps = {
  label: string;
  title: string;
  sections: ContextMenuSections;
  className: string;
  onOpenChange?: (open: boolean) => void;
};

export const MoreMenu: FC<MoreMenuProps> = ({
  label,
  title,
  sections,
  className,
  onOpenChange,
}) => (
  <MenuTrigger onOpenChange={onOpenChange}>
    <TooltipTrigger>
      <Button className={className} aria-label={label}>
        <Ellipsis size={16} aria-hidden="true" />
      </Button>
      <Tooltip>More actions</Tooltip>
    </TooltipTrigger>
    <ResponsivePopover title={title} className="run-actions-popover" placement="bottom end">
      <Menu className="run-actions-menu" aria-label={title}>
        {visibleSections(sections).flatMap((section, index) => [
          ...(index > 0
            ? [<Separator key={`before-${section.map(({ id }) => id).join()}`} />]
            : []),
          ...section.map(({ id, label: text, icon: Icon, tone, isDisabled, onAction }) => (
            <MenuItem
              key={id}
              id={id}
              textValue={text}
              isDisabled={isDisabled}
              onAction={onAction}
              className={tone === 'danger' ? 'run-action-danger' : undefined}
            >
              {Icon && <Icon size={16} aria-hidden="true" />}
              <Text slot="label">{text}</Text>
            </MenuItem>
          )),
        ])}
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);
