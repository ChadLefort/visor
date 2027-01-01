import { providerTone } from '@visor/ui/marks/provider-marks';
import type { FC } from 'react';

import { usageColor } from '~/web/runs/statusline/color';
import { Ring } from '~/web/runs/statusline/Ring';

const SIZE = 24;
const MOST = 3;

type Limit = { provider: string; percent: number };

export const UsageRings: FC<{ limits: readonly Limit[] }> = ({ limits }) => {
  const shown = limits.slice(0, MOST);
  const [only] = shown;

  if (!only || shown.length === 1) {
    return (
      <span className="home-usage-rings" style={{ color: usageColor(only?.percent ?? null) }}>
        <Ring percent={only?.percent ?? null} size={SIZE} width={SIZE * 0.11} />
        <span className="home-usage-percent" aria-hidden="true">
          {only && Math.round(only.percent)}
        </span>
      </span>
    );
  }

  const width = SIZE * (shown.length === 2 ? 0.1375 : 0.1125);
  const step = 2 * (width + SIZE * 0.05);

  return (
    <span className="home-usage-rings">
      {shown.map(({ provider, percent }, index) => (
        <span key={provider} style={{ color: providerTone(provider) ?? 'var(--dim)' }}>
          <Ring percent={percent} size={SIZE - index * step} width={width} />
        </span>
      ))}
    </span>
  );
};
