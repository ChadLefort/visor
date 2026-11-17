import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import type { FC, ReactNode } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { UnansweredBeside } from '@/web/instances/InstanceUnanswered';

import { attentionDetail, useOpenAttention } from './attention';
import { AttentionIcon } from './AttentionIcon';
import { NeedIcon } from './NeedIcon';
import type { Need } from './needs-you';
import { useOpenTarget } from './needs-you-target';

type NeedsMenuProps = {
  title: string;
  needs: Need[];
  placement: 'bottom start' | 'bottom end';
  children: ReactNode;
};

/** Needs to jump to, like everything in Needs you, opened by the button in `children`. */
export const NeedsMenu: FC<NeedsMenuProps> = ({ title, needs, placement, children }) => {
  const openTarget = useOpenTarget();
  const { open: openItem, unanswered } = useOpenAttention();

  const open = (id: string) => {
    const found = needs.find((need) => need.id === id);

    if (found?.kind === 'need') openTarget(found.need.target);
    else if (found) openItem(found.item);
  };

  return (
    <UnansweredBeside name={unanswered}>
      <MenuTrigger>
        {children}
        <ResponsivePopover title={title} className="run-actions-popover" placement={placement}>
          <Menu
            className="run-actions-menu"
            aria-label={title}
            items={needs}
            onAction={(id) => open(String(id))}
          >
            {(need) =>
              need.kind === 'need' ? (
                <MenuItem id={need.id} textValue={`${need.need.action} ${need.need.title}`}>
                  <NeedIcon item={need.need} />
                  <Text slot="label">
                    {need.need.action} {need.need.title}
                  </Text>
                  <Text slot="description">{need.need.reason}</Text>
                </MenuItem>
              ) : (
                <MenuItem id={need.id} textValue={need.item.summary}>
                  <AttentionIcon item={need.item} />
                  <Text slot="label">{need.item.summary}</Text>
                  <Text slot="description">{attentionDetail(need.item)}</Text>
                </MenuItem>
              )
            }
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    </UnansweredBeside>
  );
};
