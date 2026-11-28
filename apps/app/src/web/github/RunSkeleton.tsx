import { Bone, Lines, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

import { ButtonBone, DetailHeaderBone, IconButtonBone, TextBone } from '~/web/panels/PageSkeletons';

import '~/web/panels/assets/panels.css';
import './assets/checks.css';
import './assets/github.css';
import './assets/skeletons.css';

/** The usual length of a failed step's log as it opens, at its end. */
const LOG_LINES = 5;

/** A step's log on its way, in the log's own box, as many lines long as one usually opens to. */
export const LogBone: FC<{ label?: string }> = ({ label }) => (
  <div className="checks-log log-bone" {...(label ? skeleton(label) : {})}>
    <Lines count={LOG_LINES} />
  </div>
);

type JobShape = {
  steps: number;
  /** The job failed, so its failed step opens on its log. */
  failed: boolean;
  /** GitHub's link to the job, at the end of its heading. */
  link: boolean;
};

// The usual run: a job that failed on its last step, and a passing one.
const JOBS: JobShape[] = [
  { steps: 3, failed: true, link: true },
  { steps: 1, failed: false, link: false },
];

const StepBone: FC<{ index: number; open: boolean }> = ({ index, open }) => (
  <li style={wave(index + 2)}>
    <div className="step-log-step">
      <h4>
        <span className="step-log-row">
          <ChevronRight size={14} className="step-log-chevron" aria-hidden="true" />
          <Bone width={15} height={15} className="bone-round" />
          <span className="step-log-name">
            <Bone width={[72, 56, 96, 64][index % 4]} />
          </span>
        </span>
      </h4>
      {open && (
        <div className="step-log-panel">
          <LogBone />
        </div>
      )}
    </div>
  </li>
);

const JobBone: FC<{ job: JobShape; index: number }> = ({ job, index }) => (
  <section className="page-card job-card" style={wave(index * 3)}>
    <header className="page-card-heading job-card-heading">
      <Bone width={18} height={18} className="bone-round" />
      <h2>
        <Bone width={56} />
      </h2>
      <span className="panel-muted">
        <Bone width={48} />
      </span>
      {job.link && (
        <div className="job-card-actions">
          <span className="button button-quiet button-bone" aria-hidden="true">
            <Bone width={16} height={16} className="bone-icon" />
            <TextBone text="GitHub" />
            <Bone width={14} height={14} className="bone-icon" />
          </span>
        </div>
      )}
    </header>
    <ol className="step-log">
      {range(job.steps).map((step) => (
        <StepBone key={step} index={step} open={job.failed && step === job.steps - 1} />
      ))}
    </ol>
  </section>
);

/**
 * An Actions run as it opens: the header with its state, workflow, branch, event and time, then
 * its jobs' cards with their steps, and the failed step's log open where it will load.
 */
export const RunSkeleton: FC = () => (
  <div className="page-skeleton" {...skeleton('Reading the run')}>
    <DetailHeaderBone
      meta={
        <>
          <span className="run-state-pill pill-bone">
            <Bone width={16} height={16} className="bone-round" />
            <TextBone text="Failed" />
          </span>
          <Bone width={24} />
          <code className="branch-chip">
            <Bone width={220} />
          </code>
          <Bone width={88} />
          <Bone width={72} />
        </>
      }
      actions={
        <>
          <IconButtonBone />
          <ButtonBone label="GitHub" icon />
        </>
      }
    />
    <div className="job-list">
      {JOBS.map((job, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Bones have nothing else to tell them apart.
        <JobBone key={index} job={job} index={index} />
      ))}
    </div>
  </div>
);
