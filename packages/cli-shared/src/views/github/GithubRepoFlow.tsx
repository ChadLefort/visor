import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { fetchActionRepos } from '@visor/cli-shared/features/github/api';
import type { GithubRepo } from '@visor/cli-shared/features/github/api';
import { githubRepoToItem } from '@visor/cli-shared/features/github/presenters';
import { icons } from '@visor/cli-shared/theme/icons';
import type { NavigationRestore } from '@visor/cli-shared/types/common';
import { resultData } from '@visor/cli-shared/types/result';
import { type ReactNode, useState } from 'react';

const loadActionRepos = async () => resultData(await fetchActionRepos());

type GithubRepoSelectProps = {
  repos: GithubRepo[];
  onBack: () => void;
  onSelectRepo: (repo: GithubRepo, restore?: NavigationRestore) => void;
  initialRestore?: NavigationRestore;
};

const GithubRepoSelect = ({
  repos,
  onBack,
  onSelectRepo,
  initialRestore,
}: GithubRepoSelectProps) => {
  const items = repos.map(githubRepoToItem);

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <Header icon={icons.github} title="Select a repository:" />
      <FuzzySelect
        onBack={onBack}
        items={items}
        initialRestore={initialRestore}
        placeholder="Filter repositories..."
        onSelect={(value, restore) => {
          const repo = repos.find((entry) => entry.nameWithOwner === value);

          if (repo) onSelectRepo(repo, restore);
        }}
      />
    </box>
  );
};

type GithubRepoFlowProps = {
  onBack: () => void;
  initialRestore?: NavigationRestore;
  /** The restored selection belongs to the picker, so the list gets it only when there is no picker. */
  children: (ctx: {
    repo: GithubRepo;
    onBack: () => void;
    initialRestore?: NavigationRestore;
  }) => ReactNode;
};

const GithubRepoPicker = ({ onBack, initialRestore, children }: GithubRepoFlowProps) => {
  const {
    data: repos,
    isFetching: loading,
    error,
  } = useQuery({ queryKey: ['github-action-repos'], queryFn: loadActionRepos });

  const [selectedRepo, setSelectedRepo] = useState<GithubRepo | null>(null);

  if (loading) return <PaneLoader label="Loading repositories..." />;

  if (error)
    return (
      <ErrorMessage message={`Failed to load repositories: ${error.message}`} onBack={onBack} />
    );

  if (!repos) return <ErrorMessage message="No repositories found" onBack={onBack} />;

  if (selectedRepo) {
    return children({ repo: selectedRepo, onBack: () => setSelectedRepo(null) });
  }

  return (
    <GithubRepoSelect
      repos={repos}
      onBack={onBack}
      onSelectRepo={(repo) => setSelectedRepo(repo)}
      initialRestore={initialRestore}
    />
  );
};

/** Lets the user pick a repository, unless the CLI works in a single one. */
export const GithubRepoFlow = (props: GithubRepoFlowProps) => {
  const fixed = useApp().definition.githubRepo;

  if (!fixed) return <GithubRepoPicker {...props} />;

  const [owner = '', name = ''] = fixed.split('/');

  return props.children({
    repo: { nameWithOwner: fixed, owner, name, description: '', isPrivate: true },
    onBack: props.onBack,
    initialRestore: props.initialRestore,
  });
};
