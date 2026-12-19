import {
  HOME_USAGE_CORNER_LABELS,
  HOME_USAGE_CORNERS,
  HomeUsageCornerSchema,
} from '@visor/shared/home/home-cards';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { Label, RadioGroup, Text } from 'react-aria-components';
import * as z from 'zod/mini';

import { useHomeUsageCorner } from '~/web/home/home-layout';
import { useSettingChanges } from '~/web/settings/setting-changes';

export const UsageCornerSetting: FC = () => {
  const corner = useHomeUsageCorner();
  const changes = useSettingChanges();

  return (
    <RadioGroup
      className="field hb-usage-corner"
      value={corner}
      orientation="horizontal"
      onChange={(value) => {
        const next = z.safeParse(HomeUsageCornerSchema, value);

        if (next.success) changes.set('homeUsage', next.data, 'move the usage ring');
      }}
    >
      <Label className="hb-heading">Usage ring</Label>
      <div className="segmented">
        {HOME_USAGE_CORNERS.map((id) => (
          <Segment key={id} value={id}>
            {HOME_USAGE_CORNER_LABELS[id]}
          </Segment>
        ))}
      </div>
      <Text slot="description" className="se-note">
        Your tightest model limit, in a corner of Home.
      </Text>
    </RadioGroup>
  );
};
