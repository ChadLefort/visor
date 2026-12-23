import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import type { PageRow } from '@visor/cli-shared/page/rows';
import type { GithubJob } from '@visor/shared/github/github';

import { JobLog } from './JobLog';
import { StateLine, StateWord } from './StateLine';

const stepRows = (repo: string, { id, steps }: GithubJob): PageRow[] =>
  steps.map(({ name, state }, index) => ({
    id: `job ${id} step ${index}`,
    start: <StateLine state={state} name={name} />,
    inside: state === 'failed' ? <JobLog repo={repo} job={id} /> : undefined,
    opened: true,
  }));

export const useJobRows = () => {
  const openView = useOpenView();

  return (repo: string, jobs: readonly GithubJob[]): PageRow[] =>
    jobs.map((job) => ({
      id: `job ${job.id}`,
      start: <StateLine state={job.state} name={job.name} />,
      end: <StateWord state={job.state} />,
      ...(job.steps.length
        ? { rows: stepRows(repo, job) }
        : { inside: <JobLog repo={repo} job={job.id} /> }),
      moves: [
        {
          key: 'v',
          label: 'Whole log',
          run: () =>
            openView({ name: 'github-log-viewer', repo, jobId: job.id, jobName: job.name }),
        },
      ],
    }));
};
