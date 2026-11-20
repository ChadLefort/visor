import { Bone } from '@visor/ui/Skeleton';

/** The status line's model, thinking level and limits, as bones at their real sizes (composer.css). */
export const StatuslineSkeleton = () => (
  <div className="runtime-statusline-container composer-skeleton-status" aria-hidden="true">
    <Bone width={120} />
    <Bone width={56} />
    <Bone width={150} />
  </div>
);
