import type { HomeUsageCorner } from '@visor/shared/home/home-cards';
import type { FC } from 'react';

import { PageBar } from '~/web/panels/PageBar';

import { CustomizeHomeLink } from './CustomizeHomeLink';
import { UsageCorner } from './UsageCorner';

export const HomeBar: FC<{ usageCorner: HomeUsageCorner }> = ({ usageCorner }) => {
  const tools = (
    <div className="tool-capsule">
      {usageCorner !== 'off' && <UsageCorner corner={usageCorner} />}
      <CustomizeHomeLink />
    </div>
  );

  const left = usageCorner === 'top-left';

  return (
    <PageBar title="Home" actions={!left && tools}>
      {left && tools}
    </PageBar>
  );
};
