import type { FC } from 'react';
import { Meter } from 'react-aria-components';

type MemoryMeterProps = { name: string; used: number; limit: number };

export const MemoryMeter: FC<MemoryMeterProps> = ({ name, used, limit }) => (
  <Meter className="memory-meter" value={used} maxValue={limit} aria-label={`${name} size`}>
    {({ percentage }) => (
      <>
        <span className="memory-meter-track">
          <span
            data-full={percentage > 85 || undefined}
            style={{ width: `${Math.min(100, percentage)}%` }}
          />
        </span>
        <span className="memory-meter-count">
          {used.toLocaleString()} of {limit.toLocaleString()} characters
          {used > limit && ', over budget'}
        </span>
      </>
    )}
  </Meter>
);
