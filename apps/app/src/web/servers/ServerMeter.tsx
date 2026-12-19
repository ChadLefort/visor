import { formatPercent, meterTone } from '@visor/shared/integrations/beszel-format';
import { SegmentedMeter, SegmentedTrack } from '@visor/ui/feedback/SegmentedBar';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { useId } from 'react';
import type { FC } from 'react';

import { TONE_COLORS } from './tone-color';
import './assets/meter.css';

type ServerMeterProps = { label: string; percent: number; detail?: string };

/** A reading out of 100, yellow from 80% and red from 90%, with what it counts beneath. */
export const ServerMeter: FC<ServerMeterProps> = ({ label, percent, detail }) => {
  const labelId = useId();
  const tone = meterTone(percent);

  return (
    <div className="server-meter" data-tone={tone}>
      <span id={labelId} className="server-meter-label">
        {label}
      </span>
      <SegmentedMeter
        className="server-meter-track"
        aria-labelledby={labelId}
        value={Math.min(100, Math.max(0, percent))}
        valueLabel={detail ? `${formatPercent(percent)}, ${detail}` : formatPercent(percent)}
        color={TONE_COLORS[tone]}
      />
      <span className="server-meter-value" aria-hidden="true">
        {formatPercent(percent)}
      </span>
      {detail && (
        <span className="server-meter-detail" aria-hidden="true">
          {detail}
        </span>
      )}
    </div>
  );
};

export const ServerMeterSkeleton: FC<{ label: string; detail?: boolean }> = ({ label, detail }) => (
  <span className="server-meter">
    <span className="server-meter-label">{label}</span>
    <SegmentedTrack className="server-meter-track" />
    <span className="server-meter-value">
      <Bone width={32} />
    </span>
    {detail && (
      <span className="server-meter-detail">
        <Bone width={80} />
      </span>
    )}
  </span>
);
