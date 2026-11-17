import { GitFork } from 'lucide-react';

import {
  CARD_AT,
  COMBINED_AT,
  LINES,
  type LineState,
  lineStateAt,
  progressAt,
  stageAt,
  START_AT,
} from './split-timeline';

const STAGES = ['Split', 'Run', 'Combine'] as const;

const STATUS: Record<LineState, string> = {
  proposed: '',
  working: 'Working',
  done: 'Working',
  back: 'Handed back',
};

/**
 * The split as the MacBook's conversation shows it: the proposed lines with their model and
 * instance, then Start, then the same lines as runs, and the split lane's stage above them. Every
 * part is always laid out, so nothing moves as the beats change.
 */
export const SplitCard = ({ t }: { t: number }) => {
  const stage = stageAt(t);
  const started = t >= START_AT;

  return (
    <div className={`split-card${t >= CARD_AT ? ' shown' : ''}`}>
      <div className="split-card-head">
        <h3>
          <GitFork size={14} aria-hidden="true" />
          {started ? 'Runs · 3' : 'Split into separate conversations'}
        </h3>
        <ol className="split-stages" aria-label="Split lane">
          {STAGES.map((name) => (
            <li key={name} aria-current={name === stage ? 'step' : undefined}>
              {name}
            </li>
          ))}
        </ol>
      </div>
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
        <span className={`split-start${started ? '' : ' shown'}`}>Start 3 conversations</span>
        <span className={`split-combined${stage === 'Combine' ? ' shown' : ''}`}>
          {t >= COMBINED_AT ? 'Combined: 3 branches in one stack' : 'Combine: stacking 3 branches'}
        </span>
      </div>
    </div>
  );
};
