import type { Need } from '@visor/shared/needs-you/listed-needs';
import { InstanceMark } from '@visor/ui/marks/InstanceMark';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import type { FC, ReactNode } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { UnansweredBeside } from '~/web/instances/InstanceUnanswered';

import { useOpenAttention } from './attention';
import { AttentionDetail } from './AttentionDetail';
import { AttentionIcon } from './AttentionIcon';
import { NeedIcon } from './NeedIcon';
import { useOpenNeed } from './needs-you-target';

type NeedsMenuProps = {
  title: string;
  needs: Need[];
  placement: 'bottom start' | 'bottom end';
  children: ReactNode;
};

export const NeedsMenu: FC<NeedsMenuProps> = ({ title, needs, placement, children }) => {
  const needOpener = useOpenNeed();
  const { open: openItem, unanswered } = useOpenAttention();

  const open = (id: string) => {
    const found = needs.find((need) => need.id === id);

    if (found?.kind === 'need') needOpener.open(found.need);
    else if (found) openItem(found.item);
  };

  return (
    <UnansweredBeside name={unanswered ?? needOpener.unanswered}>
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
                  {need.need.instance && <InstanceMark {...need.need.instance} />}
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
