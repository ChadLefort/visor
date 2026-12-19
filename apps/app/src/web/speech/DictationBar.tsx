import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { LiveMascot } from '@visor/ui/marks/LiveMascot';
import type { MascotState } from '@visor/ui/marks/mascot-life';
import type { FC, ReactNode } from 'react';

import './assets/dictation.css';

type DictationBarProps = {
  levels: number[];
  label: string;
  state: MascotState;
  working?: boolean;
  children?: ReactNode;
};

const loudness = (levels: number[]) => {
  const recent = levels.slice(-4);

  return recent.reduce((sum, level) => sum + level, 0) / Math.max(1, recent.length);
};

export const DictationBar: FC<DictationBarProps> = ({
  levels,
  label,
  state,
  working,
  children,
}) => (
  <div className="dictation-bar" data-working={working || undefined}>
    <LiveMascot size={24} state={state} level={loudness(levels)} />
    {working ? (
      <LoadingRing />
    ) : (
      <span className="dictation-levels" aria-hidden="true">
        {levels.map((level, index) => (
          <span key={index} style={{ height: `${Math.round(level * 100)}%` }} />
        ))}
      </span>
    )}
    <span className="dictation-label" role="status">
      {label}
    </span>
    <span className="dictation-actions">{children}</span>
  </div>
);
