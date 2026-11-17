import type { HomeCard } from '@visor/shared/home-cards';
import type { FC } from 'react';

import { useDashboard } from '@/web/data/dashboard';
import { useHomeSources } from '@/web/home/home-sources';
import { HomeCardView } from '@/web/home/HomeCardView';
import { SkeletonCard } from '@/web/home/HomeSkeleton';

export const PreviewFace: FC<{ card: HomeCard }> = ({ card }) => {
  const dashboard = useDashboard().data;
  const sources = useHomeSources(dashboard);

  return dashboard ? (
    <HomeCardView card={card} dashboard={dashboard} sources={sources} />
  ) : (
    <SkeletonCard card={card} height={undefined} />
  );
};
