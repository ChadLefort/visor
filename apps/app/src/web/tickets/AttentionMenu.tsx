import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { AttentionItem } from '@visor/shared/needs-you/listed-needs';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import type { FC, ReactNode } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { UnansweredBeside } from '~/web/instances/InstanceUnanswered';

import { useOpenAttention } from './attention';
import { AttentionDetail } from './AttentionDetail';
import { AttentionIcon } from './AttentionIcon';

const itemId = (item: AttentionItem) => `${isRemote(item) ? item.instance.url : ''}:${item.key}`;

type AttentionMenuProps = { title: string; items: AttentionItem[]; children: ReactNode };

export const AttentionMenu: FC<AttentionMenuProps> = ({ title, items, children }) => {
  const { open, unanswered } = useOpenAttention();

  return (
    <UnansweredBeside name={unanswered}>
      <MenuTrigger>
        {children}
        <ResponsivePopover title={title} className="run-actions-popover" placement="bottom start">
          <Menu
            className="run-actions-menu"
            aria-label={title}
            onAction={(id) => {
              const item = items.find((candidate) => itemId(candidate) === id);

              if (item) open(item);
            }}
          >
            {items.map((item) => (
              <MenuItem key={itemId(item)} id={itemId(item)} textValue={item.summary}>
                <AttentionIcon item={item} />
                <Text slot="label">{item.summary}</Text>
                <Text slot="description">
                  <AttentionDetail item={item} />
                </Text>
              </MenuItem>
            ))}
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    </UnansweredBeside>
  );
};
