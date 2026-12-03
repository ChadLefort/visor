import { Bone } from '@visor/ui/feedback/Skeleton';

export const StatuslineSkeleton = () => (
  <div className="runtime-statusline-container composer-skeleton-status" aria-hidden="true">
    <Bone width={120} />
    <Bone width={56} />
    <Bone width={150} />
  </div>
);
