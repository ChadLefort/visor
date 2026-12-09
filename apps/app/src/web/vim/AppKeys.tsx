import type { FC } from 'react';

import { LeaderKeys } from './LeaderKeys';
import { useVimNavigation } from './useVimNavigation';

export const AppKeys: FC = () => {
  useVimNavigation();

  return <LeaderKeys />;
};
