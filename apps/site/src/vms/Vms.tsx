import '../wallpaper/wallpaper.css';
import './vms.css';

import { ArrowDownToLine, Box, Check, GitBranch, Laptop, LoaderCircle } from 'lucide-react';
import { useRef } from 'react';

import { DitherEye } from '../dither/DitherEye';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import {
  ASK_AT,
  PICK_AT,
  PICKED_AT,
  TASK,
  TYPE_AT,
  vmAt,
  VMS_LOOP,
  VMS_REST,
} from './vms-timeline';

const LEFT = { x: -0.8, y: 0 };

const RunsIn = ({ t }: { t: number }) => {
  const picked = t >= PICKED_AT;

  return (
    <div className="glass vm-start">
      <p className="vm-name">New chat</p>
      <p className="vm-task">
        <TypedLine text={TASK} elapsed={t - TYPE_AT} />
      </p>
      <p className="vm-label">Runs in</p>
      <ul>
        <li className={t < PICK_AT ? 'on' : ''}>
          <Laptop />
          This computer
          {t < PICK_AT && <Check />}
        </li>
        <li className={t >= PICK_AT ? `on${picked ? ' vm-picked' : ''}` : ''}>
          <Box />
          New VM
          {picked && <Check />}
        </li>
      </ul>
    </div>
  );
};

const Vm = ({ t }: { t: number }) => {
  const { setup, work } = vmAt(t);

  return (
    <div className={`glass vm-machine${setup || work.length ? ' live' : ''}`}>
      <p className="vm-name">
        <Box />
        test-chambers
        <span>its own copy of your project</span>
      </p>
      {setup && (
        <p className="vm-setup">
          <LoaderCircle className="tone-accent mac-spin" />
          {setup}
        </p>
      )}
      <ul>
        {work.map(({ after, run, result, failed }) => (
          <li key={after}>
            <b>❯</b>
            {run}
            <span className={failed ? 'failed' : ''}>{result}</span>
          </li>
        ))}
      </ul>
      <DitherEye className="vm-eye" cells={22} gaze={LEFT} />
    </div>
  );
};

const Yours = ({ t }: { t: number }) => {
  const { back } = vmAt(t);

  return (
    <div className="glass vm-yours">
      <p className="vm-name">
        <Laptop />
        Your computer
        <span>~/code/test-chambers</span>
      </p>
      <p className="vm-branch">
        <GitBranch /> main <span>no changes</span>
      </p>
      <p className={`vm-branch vm-new${back ? ' shown' : ''}`}>
        <GitBranch /> devvm/main <span>3 new commits</span>
      </p>
      <p className={`vm-button${t >= ASK_AT ? ' shown' : ''}${back ? ' done' : ''}`}>
        {back ? <Check /> : <ArrowDownToLine />}
        {back ? 'Commits brought back' : 'Bring commits back'}
      </p>
    </div>
  );
};

export const Vms = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), VMS_LOOP, VMS_REST);

  return (
    <Section
      ref={ref}
      id="vms"
      name="vms"
      words="give an agent a linux machine of its own. it works on a copy of your project, and you bring the commits back. crons can run in one too. built on devvm."
    >
      <div className="wallpaper vms-stage">
        <RunsIn t={t} />
        <Vm t={t} />
        <Yours t={t} />
      </div>
    </Section>
  );
};
