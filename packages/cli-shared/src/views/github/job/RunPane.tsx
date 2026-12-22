import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBrowse } from '@visor/cli-shared/chat/backend/useBrowse';
import { useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import { githubKey, useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { checkColor } from '@visor/cli-shared/features/github/status';
import { ItemPane, useTab } from '@visor/cli-shared/page/ItemPane';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubJob, GithubRun } from '@visor/shared/github/github';

import { JobLog } from './JobLog';
import { StateLine, StateWord } from './StateLine';

const TABS = ['Jobs'] as const;

const stepRows = (repo: string, { id, steps }: GithubJob): PageRow[] =>
  steps.map(({ name, state }, index) => ({
    id: `job ${id} step ${index}`,
    start: <StateLine state={state} name={name} />,
    inside: state === 'failed' ? <JobLog repo={repo} job={id} /> : undefined,
    opened: true,
  }));

const useJobRows = (repo: string, run: number): PageRow[] => {
  const openView = useOpenView();
  const { data, error } = useQuery(useGithubQueries().jobs(repo, run));

  if (error) return [{ id: 'error', start: <Says text={error.message} failed /> }];

  if (!data) return [{ id: 'reading', start: <Says text="Reading the jobs..." /> }];

  return data.map((job) => ({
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
        run: () => openView({ name: 'github-log-viewer', repo, jobId: job.id, jobName: job.name }),
      },
    ],
  }));
};

export const RunPane = ({ run }: { run: GithubRun }) => {
  const hex = useHex();
  const browse = useBrowse();
  const queries = useQueryClient();
  const { id, repository, title, workflow, state, branch, createdAt, url } = run;
  const name = `run ${id}`;

  return (
    <ItemPane
      id={name}
      title={workflow}
      note={title}
      facts={[
        { text: CHECK_STATE[state].runLabel, color: checkColor(hex, state) },
        { text: branch, color: hex.blue },
        { text: `Started ${relativeTime(createdAt)}` },
      ]}
      tabs={useTab(name, TABS)}
      rows={useJobRows(repository, id)}
      acts={[
        { key: 'o', label: 'Browser', run: () => browse(url) },
        {
          key: 'r',
          label: 'Refresh',
          run: () => void queries.invalidateQueries({ queryKey: githubKey(repository) }),
        },
      ]}
    />
  );
};
