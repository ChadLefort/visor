import { formatPercent, meterTone } from '@visor/shared/integrations/beszel-format';
import { Bone } from '@visor/ui/Skeleton';
import type { FC } from 'react';
import { Label, Meter } from 'react-aria-components';

import './assets/meter.css';

type ServerMeterProps = { label: string; percent: number; detail?: string };

/** A reading out of 100, yellow from 80% and red from 90%, with what it counts beneath. */
export const ServerMeter: FC<ServerMeterProps> = ({ label, percent, detail }) => (
  <Meter
    className="server-meter"
    value={Math.min(100, Math.max(0, percent))}
    valueLabel={detail ? `${formatPercent(percent)}, ${detail}` : formatPercent(percent)}
    data-tone={meterTone(percent)}
  >
    <Label className="server-meter-label">{label}</Label>
    <span className="server-meter-track" aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </span>
    <span className="server-meter-value" aria-hidden="true">
      {formatPercent(percent)}
    </span>
    {detail && (
      <span className="server-meter-detail" aria-hidden="true">
        {detail}
      </span>
    )}
  </Meter>
);

/** A meter while its reading loads: its fixed name, with bones for the bar, the value and the detail. */
export const ServerMeterSkeleton: FC<{ label: string; detail?: boolean }> = ({ label, detail }) => (
  <span className="server-meter">
    <span className="server-meter-label">{label}</span>
    <Bone height={8} className="server-meter-track" />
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
