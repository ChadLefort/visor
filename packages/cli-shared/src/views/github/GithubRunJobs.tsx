import type { View } from '@visor/cli-shared/app/view';
import { AsyncFuzzySelect } from '@visor/cli-shared/components/AsyncFuzzySelect';
import { fetchRunJobs } from '@visor/cli-shared/features/github/api';
import { githubJobToItem } from '@visor/cli-shared/features/github/presenters';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import { useHex } from '@visor/cli-shared/theme/colors';

type GithubRunJobsProps = {
  repo: string;
  runId: number;
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const GithubRunJobs = ({
  repo,
  runId,
  onNavigate,
  onBack,
  initialRestore,
}: GithubRunJobsProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <AsyncFuzzySelect
        fetcher={() => fetchRunJobs(runId, repo)}
        queryKey={['github-run-jobs', repo, runId]}
        loadingLabel="Loading jobs..."
        emptyLabel="No jobs found"
        placeholder="Filter jobs..."
        onBack={onBack}
        initialRestore={initialRestore}
        toItem={(job) => githubJobToItem(hex, job)}
        onSelectItem={(job, restore) => {
          if (!job.id) return;

          onNavigate(
            { name: 'github-log-viewer', repo, jobId: job.id, jobName: job.name },
            restore,
          );
        }}
      />
    </box>
  );
};
