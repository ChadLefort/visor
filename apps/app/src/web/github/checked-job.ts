import { checksByWorkflow } from '@visor/shared/ci/checks';
import type { GithubCheck, GithubRunDetail } from '@visor/shared/github/github';

export const checkKey = (check: GithubCheck) =>
  `${check.workflow}:${check.name}:${check.jobId ?? ''}`;

// A re-run gives each job a new id, so the chosen check is found again by its workflow and name.
export const pickCheck = (checks: GithubCheck[], chosen: GithubCheck | undefined) =>
  checks.find((check) => chosen && checkKey(check) === checkKey(chosen)) ??
  checks.find((check) => check.workflow === chosen?.workflow && check.name === chosen?.name) ??
  checksByWorkflow(checks)[0]?.checks[0];

type ActionsCheck = GithubCheck & { runId: number; jobId: number };

// Asks before GitHub starts the job again, since it spends the repository's Actions minutes and
// replaces the log on screen with the new attempt's.
export type JobProps = {
  repository: string;
  check: ActionsCheck;
  onRerun: () => void;
};

export type PullJobHeadingProps = JobProps & {
  run: GithubRunDetail | undefined;
  readingRun: boolean;
  refreshing: boolean;
  onRefresh: () => void;
};

export const rerunOf = ({ repository, check, run, readingRun, onRerun }: PullJobHeadingProps) => ({
  repository,
  runId: check.runId,
  runName: run?.run.workflow || check.workflow || 'Workflow',
  job: { id: check.jobId, name: check.name },
  onRerun,
  running: !run || readingRun || run.run.state === 'running',
  failed: run?.run.state === 'failed' || Boolean(run?.jobs.some((job) => job.state === 'failed')),
});
