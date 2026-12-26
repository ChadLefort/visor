import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubJob, GithubRun } from '@visor/shared/github/github';
import { displayTime } from '@visor/shared/time/display-time';
import { errorText } from '@visor/ui/api';
import { RefreshButton } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { ExternalLink } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';

import { ActionsRunLink } from './ActionsRunLink';
import { CiStatusIcon } from './CiStatusIcon';
import { logOptions, runOptions } from './queries';
import { LogBone, RunSkeleton } from './RunSkeleton';
import { StepLog } from './StepLog';
import '~/web/panels/assets/panels.css';
import './assets/github.css';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

const ROUTE = '/_workspace/github/$owner/$repo/actions/runs/$id';

type JobCardProps = {
  job: GithubJob;
  repository: string;
  runId?: number;
};

const JobCard: FC<JobCardProps> = ({ job, repository, runId }) => {
  // A failed job's log loads right away, even one that fails while the page is open; others load
  // when a step is opened, or once the job finishes if one was opened while it ran.
  const [wanted, setWanted] = useState(false);

  const log = useQuery({
    ...logOptions(repository, job.id),
    enabled: job.state !== 'running' && (wanted || job.state === 'failed'),
  });

  return (
    <section
      className="page-card job-card"
      aria-labelledby={`job-${job.id}`}
      data-state={job.state}
    >
      <header className="page-card-heading job-card-heading">
        <CiStatusIcon state={job.state} size={18} />
        <h2 id={`job-${job.id}`}>{job.name}</h2>
        <span className="panel-muted">{CHECK_STATE[job.state].runLabel}</span>
        {(runId !== undefined || job.url) && (
          <div className="job-card-actions">
            {runId !== undefined && (
              <ActionsRunLink repository={repository} runId={runId} described />
            )}
            {job.url && (
              <a
                className="button button-quiet"
                href={job.url}
                target="_blank"
                rel="noreferrer"
                aria-label="Open the job on GitHub"
              >
                <GithubIcon size={16} />
                GitHub
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </header>
      {log.error && <ErrorNotice>{errorText(log.error)}</ErrorNotice>}
      <StepLog
        steps={job.steps}
        text={log.data?.text}
        truncated={log.data?.truncated}
        pending={
          job.state === 'running' ? (
            <p className="checks-note">The log is ready when the job finishes.</p>
          ) : (
            <LogBone label="Reading the log" />
          )
        }
        onOpen={() => setWanted(true)}
      />
    </section>
  );
};

type RunHeaderProps = {
  title: string;
  run: GithubRun;
  refreshing: boolean;
  onRefresh: () => void;
};

const RunHeader: FC<RunHeaderProps> = ({ title, run, refreshing, onRefresh }) => (
  <header className="pull-header">
    <div className="pull-header-text">
      <h1 id={title}>{run.title || run.workflow}</h1>
      <div className="pull-header-meta">
        <span className="run-state-pill" data-state={run.state}>
          <CiStatusIcon state={run.state} />
          {CHECK_STATE[run.state].runLabel}
        </span>
        <span>{run.workflow}</span>
        <code className="branch-chip">{run.branch}</code>
        <span>{run.event.replaceAll('_', ' ')}</span>
        <time dateTime={run.createdAt} title={displayTime(run.createdAt)}>
          {relativeTime(run.createdAt)}
        </time>
      </div>
    </div>
    <div className="page-actions">
      <RefreshButton label="Refresh run" fetching={refreshing} onRefresh={onRefresh} />
      <a className="button" href={run.url} target="_blank" rel="noreferrer">
        <GithubIcon size={16} />
        GitHub
      </a>
    </div>
  </header>
);

type RunJobsProps = { repository: string; jobs: GithubJob[]; runId?: number };

export const RunJobs: FC<RunJobsProps> = ({ repository, jobs, runId }) => (
  <>
    {jobs.length === 0 && <p className="page-empty">No jobs reported yet.</p>}
    <div className="job-list">
      {jobs.map((job) => (
        <JobCard key={job.id} job={job} repository={repository} runId={runId} />
      ))}
    </div>
  </>
);

export const RunPage: FC = () => {
  const { owner, repo, id } = useParams({ from: ROUTE });
  const title = useId();
  const repository = `${owner}/${repo}`;
  const query = useQuery(runOptions(repository, Number(id)));
  const data = query.data;

  return (
    <section className="page page-wide" aria-labelledby={title}>
      <nav className="page-crumbs" aria-label="Breadcrumbs">
        <Link to="/github" search={(previous) => ({ ...previous, tab: 'actions' })}>
          Actions
        </Link>
        <span aria-hidden="true">/</span>
        <span className="mono">{repository}</span>
        <span aria-hidden="true">/</span>
        <span>Run {id}</span>
      </nav>
      {query.isPending && <RunSkeleton />}
      {query.error && <QueryErrorNotice query={query} />}
      {data && (
        <>
          <RunHeader
            title={title}
            run={data.run}
            refreshing={query.isFetching}
            onRefresh={() => {
              void query.refetch();
            }}
          />
          <RunJobs repository={repository} jobs={data.jobs} />
        </>
      )}
    </section>
  );
};
