import { GitFork } from 'lucide-react';

import {
  COMBINE_AT,
  COMBINED_AT,
  LINES,
  lineStateAt,
  progressAt,
  START_AT,
} from './split-timeline';
import type { LineState } from './split-timeline';

const STATUS: Record<LineState, string> = {
  proposed: '',
  working: 'Working',
  done: 'Working',
  back: 'Handed back',
};

// Every part stays mounted so nothing shifts as the beats change.
export const SplitCard = ({ t, shown }: { t: number; shown: boolean }) => {
  const started = t >= START_AT;

  return (
    <div className={`split-card${shown ? ' shown' : ''}`}>
      <h3>
        <GitFork size={14} aria-hidden="true" />
        {started ? `Runs · ${LINES.length}` : 'Split into separate conversations'}
      </h3>
      <ol className="split-lines">
        {LINES.map((line) => {
          const state = lineStateAt(line, t);

          return (
            <li key={line.title} className={`split-line split-line-${state}`}>
              <b>{line.title}</b>
              <span className="split-chips">
                <span className="split-chip">{line.model}</span>
                <span className="split-chip split-chip-instance">{line.instance}</span>
              </span>
              <span className="split-line-status">{STATUS[state]}</span>
              <i
                className="split-line-bar"
                style={{ transform: `scaleX(${progressAt(line, t)})` }}
                aria-hidden="true"
              />
            </li>
          );
        })}
      </ol>
      <div className="split-card-foot">
        <span className={`split-start${started ? '' : ' shown'}`}>
          {`Start ${LINES.length} conversations`}
        </span>
        <span className={`split-combined${t >= COMBINE_AT ? ' shown' : ''}`}>
          {t >= COMBINED_AT
            ? `Combined: ${LINES.length} branches in one stack`
            : `Combine: stacking ${LINES.length} branches`}
        </span>
      </div>
    </div>
  );
};
