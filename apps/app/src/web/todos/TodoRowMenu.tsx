import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Ellipsis } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Separator, Text } from 'react-aria-components';

import '~/web/runs/assets/toolbar.css';

type TodoRowMoreProps = { title: string; sections: ContextMenuItem[][] };

export const TodoRowMore: FC<TodoRowMoreProps> = ({ title, sections }) => (
  <MenuTrigger>
    <TooltipTrigger>
      <Button className="icon-button todo-more" aria-label={`More actions for ${title}`}>
        <Ellipsis size={16} aria-hidden="true" />
      </Button>
      <Tooltip>More actions</Tooltip>
    </TooltipTrigger>
    <ResponsivePopover
      title={`${title} actions`}
      className="run-actions-popover"
      placement="bottom end"
    >
      <Menu className="run-actions-menu" aria-label={`${title} actions`}>
        {sections.flatMap((section, index) => [
          ...(index > 0
            ? [<Separator key={`before-${section.map(({ id }) => id).join()}`} />]
            : []),
          ...section.map(({ id, label, icon: Icon, tone, isDisabled, onAction }) => (
            <MenuItem
              key={id}
              id={id}
              textValue={label}
              isDisabled={isDisabled}
              onAction={onAction}
              className={tone === 'danger' ? 'run-action-danger' : undefined}
            >
              {Icon && <Icon size={16} aria-hidden="true" />}
              <Text slot="label">{label}</Text>
            </MenuItem>
          )),
        ])}
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);
