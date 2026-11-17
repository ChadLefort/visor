import { SentinelMark } from '@visor/ui/SentinelMark';
import { type CSSProperties, type ReactNode, useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import {
  DONE_AT,
  LOOP,
  PROMPT,
  pulseAt,
  SENT_AT,
  TRAVEL,
  TYPE_AT,
  WORK,
} from './machines-timeline';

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

/** Many machines as a network: the mention travels down the wire, the mac-mini works, the report comes back. */
export const Machines = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), LOOP, DONE_AT + TRAVEL + 0.5);
  const progress = Math.min(1, Math.max(0, (t - SENT_AT - TRAVEL) / WORK));
  const pulse = pulseAt(t);
  const done = t >= DONE_AT + TRAVEL;

  return (
    <section
      ref={ref}
      id="machines"
      className="band band-grid machines"
      aria-labelledby="machines-title"
    >
      <h2 id="machines-title" className="display">
        Hand a chat to another machine
      </h2>
      <p className="lede">
        Mention a machine, and a model, and the chat starts there. Its report comes back to you.
      </p>
      <div className="network">
        <svg className="wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="30" y1="50" x2="70" y2="24" className={t >= SENT_AT ? 'live' : ''} />
          <line x1="30" y1="50" x2="70" y2="76" />
        </svg>
        {pulse !== undefined && (
          <i className="pulse" style={{ '--p': pulse } as CSSProperties} aria-hidden="true" />
        )}
        <Machine name="MacBook Pro" state="here" at="node-here">
          <p className="machine-prompt">
            <TypedLine text={PROMPT} elapsed={t - TYPE_AT} />
          </p>
          <p className={`machine-report${done ? ' shown' : ''}`}>12 migrations, all applied</p>
        </Machine>
        <Machine
          name="mac-mini"
          state={done || progress >= 1 ? 'done' : t >= SENT_AT + TRAVEL ? 'working' : 'idle'}
          at="node-mini"
        >
          <div className="machine-bar">
            <i style={{ transform: `scaleX(${progress})` }} />
          </div>
          <p className="machine-status">
            {progress >= 1
              ? 'Audit done on GPT-6.1 Sol'
              : t >= SENT_AT + TRAVEL
                ? 'Running the migration audit'
                : 'Idle'}
          </p>
        </Machine>
        <Machine name="devbox" state="idle" at="node-devbox">
          <p className="machine-status">Idle</p>
        </Machine>
      </div>
    </section>
  );
};
