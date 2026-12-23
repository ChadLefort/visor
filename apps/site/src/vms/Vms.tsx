import './vms.css';

import { useRef } from 'react';

import { DotCanvas } from '../dither/DotCanvas';
import { Caption } from '../motion/Caption';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import { vmDots } from './vm-dots';
import { PICK_AT, TASK, TYPE_AT, vmAt, VMS_LOOP, VMS_REST, vmStepAt } from './vms-timeline';

const RunsIn = ({ vm }: { vm: boolean }) => (
  <p className="runs-in">
    Runs in <span className={vm ? '' : 'on'}>This computer</span>
    <span className={vm ? 'on' : ''}>New VM</span>
  </p>
);

export const Vms = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), VMS_LOOP, VMS_REST);
  const vm = vmAt(t);
  const { mark, told } = vmStepAt(t);

  return (
    <Section
      ref={ref}
      id="vms"
      field="lamps"
      name="vms"
      words="give an agent a linux machine of its own. it works on a copy of your project, and you bring the commits back. crons can run in one too. built on devvm."
    >
      <div className="panel">
        <div className="panel-head">
          <p className="part-ask">
            <TypedLine text={TASK} elapsed={t - TYPE_AT} />
          </p>
          <RunsIn vm={t >= PICK_AT} />
        </div>
        <DotCanvas className="vm-dots" scene={vmDots(vm, t)}>
          <p className="vm-place vm-yours">
            <b>Your computer</b>
            {vm.back ? <span className="vm-new">devvm/main, 3 commits</span> : <span>main</span>}
          </p>
          <p className={`vm-place vm-theirs${vm.made > 0 ? ' shown' : ''}`}>
            <b>test-chambers</b>
            <span>its own copy</span>
          </p>
          <ul className="vm-log">
            {vm.work.map(({ after, run, result, failed }) => (
              <li key={after}>
                <b>❯</b> {run}
                <span className={failed ? 'failed' : ''}>{result}</span>
              </li>
            ))}
          </ul>
        </DotCanvas>
        <Caption mark={mark}>{told}</Caption>
      </div>
    </Section>
  );
};
