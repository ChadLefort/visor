import { MEMORY_NEARLY_FULL } from '@visor/shared/agents/memory';
import { SegmentedMeter } from '@visor/ui/feedback/SegmentedBar';
import type { FC } from 'react';

type MemoryMeterProps = { name: string; used: number; limit: number };

export const MemoryMeter: FC<MemoryMeterProps> = ({ name, used, limit }) => (
  <div className="memory-meter">
    <SegmentedMeter
      value={used}
      maxValue={limit}
      aria-label={`${name} size`}
      color={used / limit > MEMORY_NEARLY_FULL ? 'var(--warning)' : 'var(--accent)'}
    />
    <span className="memory-meter-count">
      {used.toLocaleString()} of {limit.toLocaleString()} characters
      {used > limit && ', over budget'}
    </span>
  </div>
);
