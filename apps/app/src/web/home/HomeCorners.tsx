import type { HomeUsageCorner } from '@visor/shared/home/home-cards';
import type { FC } from 'react';

import { CustomizeHomeLink } from './CustomizeHomeLink';
import { UsageCorner } from './UsageCorner';

export const HomeCorners: FC<{ usageCorner: HomeUsageCorner }> = ({ usageCorner }) => (
  <div className="home-corners">
    {usageCorner !== 'off' && <UsageCorner corner={usageCorner} />}
    <CustomizeHomeLink />
  </div>
);
