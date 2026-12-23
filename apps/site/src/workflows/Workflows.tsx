import './workflows.css';

import { cssVars } from '@visor/shared/appearance/css-vars';
import { Check } from 'lucide-react';
import { useRef, useState } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { DitherEye } from '../dither/DitherEye';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock, useReducedMotion } from '../motion/useClock';
import { Section } from '../section/Section';
import {
  centres,
  columns,
  finishedAt,
  playingAt,
  progressAt,
  startOf,
  WORKFLOWS,
  WORKFLOWS_LOOP,
} from './workflows-timeline';
import type { Stage, StageState, Workflow } from './workflows-timeline';

const DOWN = { x: 0, y: 0.9 };

const Runs = ({ stage, share }: { stage: Stage; share: number }) => (
  <ul className="runs">
    {stage.runs?.map(({ title, machine }, index) => (
      <li key={title} style={cssVars({ '--share': Math.min(1, share * (1.35 - index * 0.17)) })}>
        {title} <span>{machine}</span>
      </li>
    ))}
  </ul>
);

const RailStage = ({
  stage,
  index,
  state,
  share,
}: {
  stage: Stage;
  index: number;
  state: StageState;
  share: number;
}) => (
  <li className={`stage stage-${state}`}>
    {stage.runs ? (
      <Runs stage={stage} share={share} />
    ) : (
      <span className="stage-dot" aria-hidden="true">
        {state === 'done' ? <Check size={18} strokeWidth={3} /> : index + 1}
      </span>
    )}
    <span className="stage-name">{stage.name}</span>
    {state === 'asking' ? (
      <span className="stage-tag">{stage.waits?.label}</span>
    ) : (
      stage.rules?.map((rule) => (
        <span key={rule} className="stage-tag">
          {rule}
        </span>
      ))
    )}
  </li>
);

const Lanes = ({ from, to, live }: { from: number; to: number; live: boolean }) => (
  <svg
    className={live ? 'lanes lanes-live' : 'lanes'}
    style={{ left: `${from}%`, width: `${to - from}%` }}
    viewBox="0 0 100 160"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    {[83, 139].map((y) => (
      <path key={y} d={`M0 27 C 20 27 12 ${y} 32 ${y} L 68 ${y} C 88 ${y} 80 27 100 27`} />
    ))}
  </svg>
);

const StageForm = ({ stage, finished }: { stage: Stage | undefined; finished: boolean }) => (
  <dl className="stage-form">
    <div>
      <dt>{finished ? 'Done' : 'Stage'}</dt>
      <dd>{finished ? 'Checks passed' : stage?.name}</dd>
    </div>
    <div>
      <dt>{finished ? 'What you get' : 'What the agent is told'}</dt>
      <dd>{finished ? 'A pull request with green checks.' : stage?.told}</dd>
    </div>
    {!finished && stage?.commands && (
      <div>
        <dt>Commands that check the work</dt>
        <dd>
          {stage.commands.map((command) => (
            <code key={command}>{command}</code>
          ))}
        </dd>
      </div>
    )}
  </dl>
);

const Rail = ({ workflow, elapsed }: { workflow: Workflow; elapsed: number }) => {
  const { states, current, share } = progressAt(workflow, elapsed);
  const middles = centres(workflow);
  const first = middles[0] ?? 0;
  const at = middles[current] ?? first;
  const parallel = workflow.stages.findIndex((stage) => stage.runs);
  const stage = workflow.stages[current];

  return (
    <>
      <div
        className="pipeline"
        style={cssVars({
          '--first': `${first}%`,
          '--at': `${at}%`,
          '--length': `${(middles.at(-1) ?? 0) - first}%`,
          '--filled': `${at - first}%`,
          '--columns': columns(workflow),
        })}
      >
        <div className="rider">
          {states[current] === 'asking' && <p className="bubble">{stage?.waits?.ask}</p>}
          <DitherEye cells={30} gaze={DOWN} />
        </div>
        {parallel > 0 && (
          <Lanes
            from={middles[parallel - 1] ?? 0}
            to={middles[parallel + 1] ?? 0}
            live={current >= parallel}
          />
        )}
        <ol className="rail">
          {workflow.stages.map((item, index) => (
            <RailStage
              key={item.name}
              stage={item}
              index={index}
              state={states[index] ?? 'waiting'}
              share={index < current ? 1 : index === current ? share : 0}
            />
          ))}
        </ol>
      </div>
      <StageForm stage={stage} finished={elapsed >= finishedAt(workflow)} />
    </>
  );
};

export const Workflows = () => {
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  const t = useClock(useActive(ref), WORKFLOWS_LOOP, 0);
  const [ahead, setAhead] = useState(0);
  const { workflow, elapsed: playing } = playingAt((t + ahead) % WORKFLOWS_LOOP);
  const elapsed = still ? WORKFLOWS_LOOP : playing;

  return (
    <Section
      ref={ref}
      id="workflows"
      field="streams"
      name="workflows"
      words="work the way you want. three stages for a small fix, eight for a real one, or your own, with what the agent is told and what checks it."
    >
      <div className="workflows-head">
        <p className="part-hint" data-words>
          <TypedLine text={workflow.caption} elapsed={elapsed} />
        </p>
        <ToggleButtonGroup
          className="theme-chips"
          aria-label="Workflow"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[workflow.id]}
          onSelectionChange={(keys) => {
            const id = [...keys][0]?.toString();

            if (id) setAhead(startOf(id) - t + WORKFLOWS_LOOP);
          }}
        >
          {WORKFLOWS.map(({ id, name }) => (
            <ToggleButton key={id} id={id} className="theme-chip">
              {name}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </div>
      <Rail workflow={workflow} elapsed={elapsed} />
    </Section>
  );
};
