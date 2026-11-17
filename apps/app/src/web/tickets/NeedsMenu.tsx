import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import type { FC, ReactNode } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { UnansweredBeside } from '@/web/instances/InstanceUnanswered';

import { useOpenAttention } from './attention';
import { AttentionDetail } from './AttentionDetail';
import { AttentionIcon } from './AttentionIcon';
import { NeedIcon } from './NeedIcon';
import type { Need } from './needs-you';
import { useOpenTarget } from './needs-you-target';

type NeedsMenuProps = {
  needs: Need[];
  placement: 'bottom start' | 'bottom end';
  children: ReactNode;
};

/** Everything in Needs you to jump to, opened by the button in `children`. */
export const NeedsMenu: FC<NeedsMenuProps> = ({ needs, placement, children }) => {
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
        <ResponsivePopover title="Needs you" className="run-actions-popover" placement={placement}>
          <Menu
            className="run-actions-menu"
            aria-label="Needs you"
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
                  <Text slot="description">
                    <AttentionDetail item={need.item} />
                  </Text>
                </MenuItem>
              )
            }
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
    </UnansweredBeside>
  );
};
