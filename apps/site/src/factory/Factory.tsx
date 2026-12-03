import { cssVars } from '@visor/shared/appearance/css-vars';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { Check, Minus } from 'lucide-react';
import { useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import {
  ANSWERED_AT,
  ASKED_AT,
  AUTO_AT,
  currentStage,
  FACTORY_LOOP,
  factoryCaption,
  FINISHED_AT,
  PACE,
  STAGES,
  stageStates,
} from './factory-timeline';
import type { StageState } from './factory-timeline';

const LABEL: Partial<Record<StageState, string>> = {
  approval: 'Needs approval',
  skipped: 'Skipped',
  blocked: 'Blocked',
};

const Stage = ({ name, index, state }: { name: string; index: number; state: StageState }) => (
  <li className={`stage stage-${state}`}>
    <span className="stage-dot" aria-hidden="true">
      {state === 'done' ? (
        <Check size={18} strokeWidth={3} />
      ) : state === 'skipped' ? (
        <Minus size={16} />
      ) : (
        index + 1
      )}
    </span>
    <span className="stage-name">{name}</span>
    {LABEL[state] && <span className="stage-tag">{LABEL[state]}</span>}
  </li>
);

const Rider = ({ t, at }: { t: number; at: number }) => (
  <div className="rider" style={cssVars({ '--at': at })}>
    {t >= ASKED_AT && t < ANSWERED_AT + 1.4 * PACE && (
      <p className="bubble bubble-bot">Should the banner be dismissible?</p>
    )}
    <MascotMark className="mascot" size={64} look={{ x: 0, y: 3 }} />
    {t >= ANSWERED_AT && t < ANSWERED_AT + 1.4 * PACE && (
      <p className="bubble bubble-you">Dismissible, and remember it</p>
    )}
  </div>
);

export const Factory = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), FACTORY_LOOP, FINISHED_AT + 1);
  const states = stageStates(t);
  const caption = factoryCaption(t);
  const at = currentStage(states);
  const filled = states.filter((state) => state === 'done' || state === 'skipped').length;
  const auto = t >= AUTO_AT;

  return (
    <section
      ref={ref}
      id="factory"
      className="band band-dark factory"
      aria-labelledby="factory-title"
    >
      <div className="factory-head">
        <div>
          <h2 id="factory-title" className="display">
            A software factory
          </h2>
          <p className="factory-caption">
            <TypedLine text={caption.text} elapsed={t - caption.start} />
          </p>
        </div>
        <div
          className={`mode-switch${auto ? ' mode-auto' : ''}`}
          role="img"
          aria-label={auto ? 'Auto mode' : 'Manual mode'}
        >
          <span>Manual</span>
          <i />
          <span>Auto</span>
        </div>
      </div>
      <div className="pipeline" style={cssVars({ '--filled': filled / STAGES.length })}>
        <Rider t={t} at={at} />
        <ol className="rail">
          {STAGES.map((name, index) => (
            <Stage key={name} name={name} index={index} state={states[index] ?? 'waiting'} />
          ))}
        </ol>
      </div>
      <p className={`factory-result${t >= FINISHED_AT ? ' shown' : ''}`}>
        test-chambers#135 · Checks passed · Ready to merge
      </p>
    </section>
  );
};
