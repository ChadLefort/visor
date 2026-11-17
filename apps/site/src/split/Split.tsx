import { useRef } from 'react';

import { Machine } from '../machines/Machines';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Council } from './Council';
import {
  type Line,
  LINES,
  lineStateAt,
  LOOP,
  progressAt,
  pulseAt,
  REQUEST,
  REST,
  TYPE_AT,
} from './split-timeline';
import { SplitCard } from './SplitCard';

// Where the wires run, in percent of the fleet: from the MacBook's foot to the top of each machine.
const FROM = { x: 50, y: 55 };
const TO = { left: { x: 16, y: 71 }, right: { x: 84, y: 71 } };

/** A machine a line went to: idle until its message arrives, then its line's work and report. */
const Remote = ({ line, t }: { line: Line; t: number }) => {
  const state = lineStateAt(line, t);
  const progress = progressAt(line, t);
  const working = progress > 0 && state === 'working';
  const done = state === 'done' || state === 'back';

  return (
    <Machine
      name={line.instance}
      state={done ? 'done' : working ? 'working' : 'idle'}
      at={`fleet-node fleet-${line.wire ?? 'here'}`}
    >
      <p className="machine-model">
        {working || done ? `${line.title} on ${line.model}` : 'No run'}
      </p>
      <div className="machine-bar">
        <i style={{ transform: `scaleX(${progress})` }} />
      </div>
      <p className="machine-status">{done ? 'Handed back' : working ? 'Working' : 'Idle'}</p>
    </Machine>
  );
};

/**
 * One request split into lines of work: the MacBook asks, its split card names each line's machine
 * and model, Start sends two down the wires while one stays here, and the reports come back.
 */
export const Split = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), LOOP, REST);
  const remotes = LINES.filter((line) => line.wire);

  return (
    <section ref={ref} id="split" className="band band-dark split" aria-labelledby="split-title">
      <h2 id="split-title" className="display">
        Split work across machines
      </h2>
      <p className="lede">
        Ask for a split, and each line runs on the machine and model you pick. Their reports come
        back to one conversation, and Combine stacks their branches.
      </p>
      <div className="fleet">
        <svg className="wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {remotes.map((line) => {
            const to = TO[line.wire ?? 'left'];

            return (
              <line
                key={line.title}
                x1={FROM.x}
                y1={FROM.y}
                x2={to.x}
                y2={to.y}
                className={lineStateAt(line, t) === 'proposed' ? '' : 'live'}
              />
            );
          })}
        </svg>
        {remotes.map((line) => {
          const pulse = pulseAt(line, t);
          const to = TO[line.wire ?? 'left'];

          return (
            pulse !== undefined && (
              <i
                key={line.title}
                className="pulse fleet-pulse"
                style={{
                  left: `${FROM.x + (to.x - FROM.x) * pulse}%`,
                  top: `${FROM.y + (to.y - FROM.y) * pulse}%`,
                }}
                aria-hidden="true"
              />
            )
          );
        })}
        <Machine name="MacBook Pro" state="here" at="fleet-node fleet-here">
          <p className="machine-prompt">
            <TypedLine text={REQUEST} elapsed={t - TYPE_AT} />
          </p>
          <SplitCard t={t} />
        </Machine>
        {remotes.map((line) => (
          <Remote key={line.title} line={line} t={t} />
        ))}
      </div>
      <ul className="split-notes">
        <li>
          A chat can start runs too, and stays a chat. Each line stops after the stage you pick, and
          Carry on takes a run further.
        </li>
        <li>In the @ menu, a subagent can take a model of its own.</li>
      </ul>
      <Council />
    </section>
  );
};
