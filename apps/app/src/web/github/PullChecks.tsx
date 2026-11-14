import { useQuery } from '@tanstack/react-query';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubCheck, GithubRunDetail } from '@visor/shared/github';
import { errorText } from '@visor/ui/api';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ExternalLink } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';

import { ActionsRunLink } from './ActionsRunLink';
import { StepsSkeleton } from './ChecksSkeleton';
import { CiStatusIcon } from './CiStatusIcon';
import { JobHeading } from './JobHeading';
import { isGithubUrl } from './links';
import { logOptions, runOptions } from './queries';
import { RerunActions } from './RerunActions';
import { StepLog } from './StepLog';

const groups = (checks: GithubCheck[]) => {
  const byWorkflow = new Map<string, GithubCheck[]>();

  for (const check of [...checks].sort(
    (a, b) => CHECK_STATE[a.state].order - CHECK_STATE[b.state].order,
  ))
    byWorkflow.set(check.workflow ?? 'Other checks', [
      ...(byWorkflow.get(check.workflow ?? 'Other checks') ?? []),
      check,
    ]);

  return [...byWorkflow];
};

const checkKey = (check: GithubCheck) => `${check.workflow}:${check.name}:${check.jobId ?? ''}`;

// A re-run gives each job a new id, so the chosen check is found again by its workflow and name.
const pickCheck = (checks: GithubCheck[], chosen: GithubCheck | undefined) =>
  checks.find((check) => chosen && checkKey(check) === checkKey(chosen)) ??
  checks.find((check) => check.workflow === chosen?.workflow && check.name === chosen?.name);

type ActionsCheck = GithubCheck & { runId: number; jobId: number };

// Asks before GitHub starts the job again, since it spends the repository's Actions minutes and
// replaces the log on screen with the new attempt's.
type JobProps = {
  repository: string;
  check: ActionsCheck;
  /** Keeps the re-run job on screen once its new attempt starts. */
  onRerun: () => void;
};

// The job's run in the app and the job on GitHub.
const JobLinks: FC<{ repository: string; check: ActionsCheck }> = ({ repository, check }) => {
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

type PullJobHeadingProps = JobProps & {
  run: GithubRunDetail | undefined;
  readingRun: boolean;
  refreshing: boolean;
  onRefresh: () => void;
};

const PullJobHeading: FC<PullJobHeadingProps> = ({
  repository,
  check,
  run,
  readingRun,
  refreshing,
  onRefresh,
  onRerun,
}) => (
  <JobHeading
    name={check.name}
    workflow={check.workflow}
    state={check.state}
    refreshing={refreshing}
    onRefresh={onRefresh}
  >
    <RerunActions
      repository={repository}
      runId={check.runId}
      runName={run?.run.workflow || check.workflow || 'Workflow'}
      job={{ id: check.jobId, name: check.name }}
      onRerun={onRerun}
      running={!run || readingRun || run.run.state === 'running'}
      failed={
        run?.run.state === 'failed' || Boolean(run?.jobs.some((job) => job.state === 'failed'))
      }
    />
    <JobLinks repository={repository} check={check} />
  </JobHeading>
);

// An Actions job's steps and log, the same view as a run's checks dialog.
const JobDetail: FC<JobProps> = ({ repository, check, onRerun }) => {
  const run = useQuery(runOptions(repository, check.runId));
  const job = run.data?.jobs.find((item) => item.id === check.jobId);
  // GitHub has no log until the job finishes, so a running job's loads once its run says it has.
  const running = (job?.state ?? check.state) === 'running';
  const log = useQuery({ ...logOptions(repository, check.jobId), enabled: !running });

  return (
    <section
      className="checks-job-detail"
      aria-label={`${check.name} log`}
      {...{ [VIM.pane]: true, [VIM.list]: 'controls' }}
    >
      <PullJobHeading
        repository={repository}
        check={check}
        run={run.data}
        readingRun={run.isFetching}
        refreshing={log.isFetching}
        onRefresh={() => {
          if (!running) void log.refetch();

          void run.refetch();
        }}
        onRerun={onRerun}
      />
      {log.isError && (
        <ErrorNotice
          retry={() => {
            void log.refetch();
          }}
        >
          {errorText(log.error)}
        </ErrorNotice>
      )}
      {run.isPending && <StepsSkeleton label="Reading steps" />}
      {job && (
        <StepLog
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

const ExternalDetail: FC<{ check: GithubCheck }> = ({ check }) => (
  <section
    className="checks-job-detail"
    aria-label={check.name}
    {...{ [VIM.pane]: true, [VIM.list]: 'controls' }}
  >
    <header className="checks-job-heading">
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

type PullChecksProps = { repository: string; checks: GithubCheck[]; toolbar?: ReactNode };

// Checks on the head commit beside the selected job's steps and log.
export const PullChecks: FC<PullChecksProps> = ({ repository, checks, toolbar }) => {
  const [chosen, setChosen] = useState<GithubCheck>();
  const sorted = groups(checks);
  const selected = pickCheck(checks, chosen) ?? sorted[0]?.[1][0];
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
            {sorted.map(([workflow, items]) => (
              <section key={workflow} className="checks-run">
                <header>
                  <span>{workflow}</span>
                </header>
                <ul>
                  {items.map((check) => (
                    <li key={checkKey(check)}>
                      <Button
                        className="checks-job"
                        {...{ [VIM.item]: true }}
                        data-selected={selected === check || undefined}
                        onPress={() => setChosen(check)}
                      >
                        <CiStatusIcon state={check.state} size={15} />
                        {check.name}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </nav>
          {selected?.runId !== undefined && selected.jobId !== undefined ? (
            <JobDetail
              key={checkKey(selected)}
              repository={repository}
              check={{ ...selected, runId: selected.runId, jobId: selected.jobId }}
              onRerun={() => setChosen(selected)}
            />
          ) : (
            selected && <ExternalDetail check={selected} />
          )}
        </div>
      )}
    </div>
  );
};
