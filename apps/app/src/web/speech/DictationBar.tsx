import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import type { FC, ReactNode } from 'react';

import './assets/dictation.css';

type DictationBarProps = {
  levels: number[];
  label: string;
  working?: boolean;
  children?: ReactNode;
};

export const DictationBar: FC<DictationBarProps> = ({ levels, label, working, children }) => (
  <div className="dictation-bar" data-working={working || undefined}>
    <MascotMark size={24} />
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
