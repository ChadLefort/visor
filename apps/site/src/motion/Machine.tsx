import { SentinelMark } from '@visor/ui/SentinelMark';
import type { ReactNode } from 'react';

type State = 'idle' | 'working' | 'done' | 'here';

export const Machine = ({
  name,
  state,
  at,
  children,
}: {
  name: string;
  state: State;
  at: string;
  children?: ReactNode;
}) => (
  <div className={`machine machine-${state} ${at}`}>
    <div className="machine-head">
      <b>{name}</b>
      <SentinelMark
        className="sentinel"
        size={64}
        look={
          state === 'working' ? { x: 0, y: 2 } : state === 'here' ? { x: 3, y: 0 } : { x: 0, y: 0 }
        }
      />
    </div>
    {children}
  </div>
);
