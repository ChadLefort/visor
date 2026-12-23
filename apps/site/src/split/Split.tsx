import './split.css';

import { useRef } from 'react';

import { DotCanvas } from '../dither/DotCanvas';
import { Caption } from '../motion/Caption';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import { splitDots } from './split-dots';
import { LOOP, REQUEST, REST, seatsAt, stageAt, STAGES, toldAt, TYPE_AT } from './split-timeline';

export const Split = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), LOOP, REST);
  const seats = seatsAt(t);
  const stage = stageAt(t);

  return (
    <Section
      ref={ref}
      id="orchestrate"
      field="halo"
      name="orchestrate"
      words="ask for a split. each part runs on the machine and model you pick, then combine stacks their branches and a council of models can read the result."
    >
      <div className="panel">
        <div className="panel-head">
          <p className="part-ask">
            <TypedLine text={REQUEST} elapsed={t - TYPE_AT} />
          </p>
          <ol className="steps" aria-label="Stages">
            {STAGES.map((name) => (
              <li key={name} aria-current={name === stage ? 'step' : undefined}>
                {name}
              </li>
            ))}
          </ol>
        </div>
        <DotCanvas className="split-dots" scene={splitDots(seats, t)}>
          <ul className="seats">
            {seats.map(({ name, detail, status }) => (
              <li key={name}>
                <b>{name}</b>
                <span>{detail}</span>
                <span className={status === 'Working' ? 'seat-busy' : ''}>{status}</span>
              </li>
            ))}
          </ul>
        </DotCanvas>
        <Caption mark={stage}>{toldAt(t)}</Caption>
      </div>
    </Section>
  );
};
