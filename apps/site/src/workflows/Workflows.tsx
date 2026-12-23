import './workflows.css';

import { useRef, useState } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { DotCanvas } from '../dither/DotCanvas';
import { Caption } from '../motion/Caption';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useStill } from '../motion/useStill';
import { Section } from '../section/Section';
import { LANES, workflowDots } from './workflow-dots';
import {
  centres,
  finishedAt,
  playingAt,
  progressAt,
  startOf,
  WORKFLOWS,
  WORKFLOWS_LOOP,
} from './workflows-timeline';
import type { Stage, StageState, Workflow } from './workflows-timeline';

const Runs = ({ stage }: { stage: Stage }) => (
  <ul className="runs">
    {stage.runs?.map(({ title, machine }, index) => (
      <li key={title} style={{ top: (LANES[index] ?? 0) * 3 }}>
        {title} <span>{machine}</span>
      </li>
    ))}
  </ul>
);

const RailStage = ({ stage, state, at }: { stage: Stage; state: StageState; at: number }) => (
  <li className={`stage stage-${state}`} style={{ left: `${at}%` }}>
    <span className={stage.runs ? 'visually-hidden' : 'stage-name'}>{stage.name}</span>
    {stage.runs && <Runs stage={stage} />}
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

const Rail = ({ workflow, elapsed }: { workflow: Workflow; elapsed: number }) => {
  const { states, current } = progressAt(workflow, elapsed);
  const middles = centres(workflow);
  const stage = workflow.stages[current];

  return (
    <div className="pipeline">
      <DotCanvas className="track" scene={workflowDots(workflow, elapsed)}>
        {states[current] === 'asking' && (
          <p className="bubble" style={{ left: `${middles[current] ?? 0}%` }}>
            {stage?.waits?.ask}
          </p>
        )}
        <ol className="rail">
          {workflow.stages.map((item, index) => (
            <RailStage
              key={item.name}
              stage={item}
              state={states[index] ?? 'waiting'}
              at={middles[index] ?? 0}
            />
          ))}
        </ol>
      </DotCanvas>
      {elapsed >= finishedAt(workflow) ? (
        <Caption mark="Done">A pull request with green checks.</Caption>
      ) : (
        <Caption mark={stage?.name ?? ''}>
          {stage?.told}
          {stage?.commands?.map((command) => (
            <code key={command}>{command}</code>
          ))}
        </Caption>
      )}
    </div>
  );
};

export const Workflows = () => {
  const ref = useRef<HTMLElement>(null);
  const still = useStill();
  const t = useClock(useActive(ref), WORKFLOWS_LOOP, 0);
  const [ahead, setAhead] = useState(0);
  const { workflow, elapsed: playing } = playingAt((t + ahead) % WORKFLOWS_LOOP);
  const elapsed = still ? WORKFLOWS_LOOP : playing;

  return (
    <Section
      ref={ref}
      id="workflows"
      field="dusk"
      name="workflows"
      words="work the way you want. three stages for a small fix, eight for a real one, or your own, with what the agent is told and what checks it."
    >
      <div className="panel">
        <div className="panel-head">
          <p className="part-hint">
            <TypedLine text={workflow.caption} elapsed={elapsed} />
          </p>
          <ToggleButtonGroup
            className="ways"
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
              <ToggleButton key={id} id={id} className="way">
                {name}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </div>
        <Rail workflow={workflow} elapsed={elapsed} />
      </div>
    </Section>
  );
};
