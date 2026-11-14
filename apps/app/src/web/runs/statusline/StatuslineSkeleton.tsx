import { Bone } from '@visor/ui/Skeleton';

import { useRememberedUsageWarning } from './usage-warning';

/**
 * The status line's model, thinking level and limits, as bones at their real sizes (composer.css).
 * It carries the limit warning the account showed last time on this device, which opens a phone's
 * resting composer as the real warning will.
 */
export const StatuslineSkeleton = () => {
  const warning = useRememberedUsageWarning();

  return (
    <div
      className="runtime-statusline-container composer-skeleton-status"
      aria-hidden="true"
      data-warning={warning || undefined}
    >
      <Bone width={120} />
      <Bone width={56} />
      <Bone width={150} />
    </div>
  );
};
