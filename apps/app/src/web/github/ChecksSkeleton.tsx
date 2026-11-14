import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import './assets/checks.css';

/** A job's steps on their way: one row per step, as the step log lists them. */
export const StepsSkeleton: FC<{ label?: string }> = ({ label }) => (
  <ol className="step-log" {...(label ? skeleton(label) : {})}>
    {range(4).map((step) => (
      <li key={step} style={wave(step + 2)}>
        <div className="step-log-row">
          <ChevronRight size={14} className="step-log-chevron" aria-hidden="true" />
          <Bone width={15} height={15} className="bone-round" />
          <span className="step-log-name">
            <Bone width={[90, 70, 120, 60][step]} />
          </span>
        </div>
      </li>
    ))}
  </ol>
);

/** Checks on their way: runs and jobs down the side, the first job's steps beside them. */
export const ChecksSkeleton: FC<{ label: string }> = ({ label }) => (
  <div className="checks-body" {...skeleton(label)}>
    <nav className="checks-runs">
      <section className="checks-run">
        <header>
          <Bone width={16} height={16} className="bone-round" />
          <Bone width={60} />
        </header>
        <ul>
          {range(2).map((job) => (
            <li key={job} style={wave(job + 1)}>
              <span className="checks-job">
                <Bone width={15} height={15} className="bone-round" />
                <Bone width={job ? 50 : 70} />
              </span>
            </li>
          ))}
        </ul>
      </section>
    </nav>
    <section className="checks-job-detail">
      <header className="checks-job-heading">
        <Bone width={18} height={18} className="bone-round" />
        <Bone width={120} />
      </header>
      <StepsSkeleton />
    </section>
  </div>
);
