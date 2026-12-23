import { useQuery } from '@tanstack/react-query';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { checkColor } from '@visor/cli-shared/features/github/status';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { ItemPane } from '@visor/cli-shared/page/ItemPane';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import type { GithubRun } from '@visor/shared/github/github';

import { useRefresh } from '../useRefresh';
import { useJobRows } from './useJobRows';

const useRunRows = (repo: string, run: number): PageRow[] => {
  const jobRows = useJobRows();
  const { data, error } = useQuery(useGithubQueries().jobs(repo, run));

  if (error) return [{ id: 'error', start: <Says text={error.message} failed /> }];

  if (!data) return [{ id: 'reading', start: <Says text="Reading the jobs..." /> }];

  return jobRows(repo, data);
};

export const RunPane = ({ run }: { run: GithubRun }) => {
  const hex = useHex();
  const browse = useBrowse();
  const { id, repository, title, workflow, state, branch, createdAt, url } = run;

  return (
    <ItemPane
      id={`run ${id}`}
      title={workflow}
      note={title}
      facts={[
        { text: CHECK_STATE[state].runLabel, color: checkColor(hex, state) },
        { text: branch, color: hex.blue },
        { text: `Started ${relativeTime(createdAt)}` },
      ]}
      rows={useRunRows(repository, id)}
      acts={[{ key: 'o', label: 'Browser', run: () => browse(url) }, useRefresh(repository)]}
    />
  );
};
