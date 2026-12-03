import type { View } from '@visor/cli-shared/app/view';
import { AsyncFuzzySelect } from '@visor/cli-shared/components/AsyncFuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import type { GithubPullChecks } from '@visor/cli-shared/features/github/api';
import { githubPrToItem } from '@visor/cli-shared/features/github/presenters';
import type { NavigationRestore } from '@visor/cli-shared/navigation/navigation-restore';
import type { Result } from '@visor/cli-shared/result';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type GithubPrListProps = {
  title: string;
  loadingLabel: string;
  emptyLabel: string;
  errorHint?: string;
  fetcher: () => Promise<Result<GithubPullChecks[]>>;
  queryKey: readonly unknown[];
  repo: string;
  onNavigate: (view: View, restore?: NavigationRestore) => void;
  onBack: () => void;
  initialRestore?: NavigationRestore;
};

export const GithubPrList = ({
  title,
  loadingLabel,
  emptyLabel,
  errorHint,
  fetcher,
  queryKey,
  repo,
  onNavigate,
  onBack,
  initialRestore,
}: GithubPrListProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <Header icon={icons.github} title={title} />
      <AsyncFuzzySelect
        fetcher={fetcher}
        queryKey={queryKey}
        loadingLabel={loadingLabel}
        emptyLabel={emptyLabel}
        errorHint={errorHint}
        placeholder="Filter PRs..."
        onBack={onBack}
        initialRestore={initialRestore}
        toItem={(pr) => githubPrToItem(hex, pr)}
        onSelectItem={(pr, restore) =>
          onNavigate({ name: 'github-pr-detail', repo, prNumber: pr.pull.number }, restore)
        }
      />
    </box>
  );
};
