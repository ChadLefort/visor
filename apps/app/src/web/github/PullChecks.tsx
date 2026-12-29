import { useQuery } from '@tanstack/react-query';
import { checksByWorkflow } from '@visor/shared/ci/checks';
import type { GithubCheck } from '@visor/shared/github/github';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { ActionsRunLink } from './ActionsRunLink';
import { checkKey, pickCheck, rerunOf } from './checked-job';
import type { JobProps, PullJobHeadingProps } from './checked-job';
import { StepsSkeleton } from './ChecksSkeleton';
import { CiStatusIcon } from './CiStatusIcon';
import { JobHeading } from './JobHeading';
import { isGithubUrl } from './links';
import { logOptions, runOptions } from './queries';
import { RerunActions } from './RerunActions';
import { StepLog } from './StepLog';

const JobLinks: FC<Pick<JobProps, 'repository' | 'check'>> = ({ repository, check }) => {
  return (
    <>
      <ActionsRunLink repository={repository} runId={check.runId} />
      {check.url && (
        <a className="button button-quiet" href={check.url} target="_blank" rel="noreferrer">
          <GithubIcon size={16} />
          GitHub
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      )}
    </>
  );
};

const PullJobHeading: FC<PullJobHeadingProps> = (props) => {
  const { repository, check, refreshing, onRefresh } = props;

  return (
    <JobHeading
      name={check.name}
      workflow={check.workflow}
      state={check.state}
      refreshing={refreshing}
      onRefresh={onRefresh}
    >
      <RerunActions {...rerunOf(props)} />
      <JobLinks repository={repository} check={check} />
    </JobHeading>
  );
};

type JobDetailProps = JobProps & {
  renderHeading?: (props: PullJobHeadingProps) => ReactNode;
  wrap?: boolean;
  scrollToFailure?: boolean;
};

const JobDetail: FC<JobDetailProps> = ({
  repository,
  check,
  onRerun,
  renderHeading,
  wrap,
  scrollToFailure,
}) => {
  const run = useQuery(runOptions(repository, check.runId));
  const job = run.data?.jobs.find((item) => item.id === check.jobId);
  // GitHub has no log until the job finishes, so a running job's loads once its run says it has.
  const running = (job?.state ?? check.state) === 'running';
  const log = useQuery({ ...logOptions(repository, check.jobId), enabled: !running });

  const headed = {
    repository,
    check,
    run: run.data,
    readingRun: run.isFetching,
    refreshing: log.isFetching,
    onRefresh: () => {
      if (!running) void log.refetch();

      void run.refetch();
    },
    onRerun,
  };

  return (
    <section
      className="checks-job-detail"
      aria-label={`${check.name} log`}
      {...{ [VIM.pane]: true, [VIM.list]: 'controls' }}
    >
      {renderHeading ? renderHeading(headed) : <PullJobHeading {...headed} />}
      {run.isError && !run.data && <QueryErrorNotice query={run} />}
      {log.isError && <QueryErrorNotice query={log} />}
      {run.isPending && <StepsSkeleton label="Reading steps" />}
      {job && (
        <StepLog
          wrap={wrap}
          scrollToFailure={scrollToFailure}
          steps={job.steps}
          text={log.data?.text}
          truncated={log.data?.truncated}
          pending={
            log.isError ? (
              <p className="checks-note">
                The log could not be loaded. Retry or open it in GitHub.
              </p>
            ) : running ? (
              <p className="checks-note">The log is ready when the job finishes.</p>
            ) : undefined
          }
        />
      )}
    </section>
  );
};

type ExternalDetailProps = { check: GithubCheck; back?: ReactNode };

const ExternalDetail: FC<ExternalDetailProps> = ({ check, back }) => (
  <section
    className="checks-job-detail"
    aria-label={check.name}
    {...{ [VIM.pane]: true, [VIM.list]: 'controls' }}
  >
    <header className="checks-job-heading">
      {back}
      <CiStatusIcon state={check.state} size={18} />
      <div>
        <h3>{check.name}</h3>
        <span>Reported by an outside service</span>
      </div>
      {check.url && (
        <div className="checks-job-actions">
          <a className="button button-quiet" href={check.url} target="_blank" rel="noreferrer">
            {isGithubUrl(check.url) && <GithubIcon size={16} />}
            Details
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      )}
    </header>
    <p className="checks-empty">
      This check isn&apos;t a GitHub Actions job, so its log lives with the service.
    </p>
  </section>
);

type CheckDetailProps = Omit<JobDetailProps, 'check'> & ExternalDetailProps;

export const CheckDetail: FC<CheckDetailProps> = ({ check, back, ...job }) =>
  check.runId !== undefined && check.jobId !== undefined ? (
    <JobDetail {...job} check={{ ...check, runId: check.runId, jobId: check.jobId }} />
  ) : (
    <ExternalDetail check={check} back={back} />
  );

type WorkflowChecksProps = {
  workflow: string;
  checks: GithubCheck[];
  selected: GithubCheck | undefined;
  onSelect: (check: GithubCheck) => void;
};

const WorkflowChecks: FC<WorkflowChecksProps> = ({ workflow, checks, selected, onSelect }) => (
  <section className="checks-run">
    <header>
      <span>{workflow}</span>
    </header>
    <ul>
      {checks.map((check) => (
        <li key={checkKey(check)}>
          <Button
            className="checks-job"
            {...{ [VIM.item]: true }}
            data-selected={selected === check || undefined}
            onPress={() => onSelect(check)}
          >
            <CiStatusIcon state={check.state} size={15} />
            {check.name}
          </Button>
        </li>
      ))}
    </ul>
  </section>
);

type CheckListProps = {
  checks: GithubCheck[];
  selected: GithubCheck | undefined;
  onSelect: (check: GithubCheck) => void;
};

export const CheckList: FC<CheckListProps> = ({ checks, selected, onSelect }) =>
  checksByWorkflow(checks).map((group) => (
    <WorkflowChecks
      key={group.workflow}
      workflow={group.workflow}
      checks={group.checks}
      selected={selected}
      onSelect={onSelect}
    />
  ));

type PullChecksProps = { repository: string; checks: GithubCheck[]; toolbar?: ReactNode };

export const PullChecks: FC<PullChecksProps> = ({ repository, checks, toolbar }) => {
  const [chosen, setChosen] = useState<GithubCheck>();
  const selected = pickCheck(checks, chosen);
  const passed = checks.filter((check) => check.state === 'passed').length;

  return (
    <div className="pull-panel checks-dialog pull-checks">
      <header className="checks-heading">
        <div>
          <h2>Checks</h2>
          <span className="mono">
            {passed} of {checks.length} passed
          </span>
        </div>
        <div className="checks-heading-actions">{toolbar}</div>
      </header>
      {checks.length === 0 ? (
        <p className="checks-empty">No checks reported for the latest commit.</p>
      ) : (
        <div className="checks-body">
          <nav
            className="checks-runs"
            aria-label="Checks"
            {...{ [VIM.pane]: true, [VIM.list]: true }}
          >
            <CheckList checks={checks} selected={selected} onSelect={setChosen} />
          </nav>
          {selected && (
            <CheckDetail
              key={checkKey(selected)}
              repository={repository}
              check={selected}
              onRerun={() => setChosen(selected)}
            />
          )}
        </div>
      )}
    </div>
  );
};
