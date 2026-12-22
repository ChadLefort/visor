import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import type { GithubPullChecks, GithubPullPage } from '@visor/cli-shared/features/github/api';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { ItemPane, useTab } from '@visor/cli-shared/page/ItemPane';
import type { ItemLink } from '@visor/cli-shared/page/ItemPane';
import { Says } from '@visor/cli-shared/page/Says';
import { useLinkedWorktrees } from '@visor/cli-shared/views/worktrees/useLinkedWorktrees';
import { pullTicket } from '@visor/shared/github/github';
import type { GithubPull } from '@visor/shared/github/github';

import { useChangeRows } from './useChangeRows';
import { useOverviewRows } from './useOverviewRows';
import { usePullActs } from './usePullActs';
import { usePullFacts } from './usePullFacts';

const TABS = ['Overview', 'Changes'] as const;

const usePullLinks = (pull: GithubPull): ItemLink[] => {
  const { jira, githubRepo } = useApp().definition;
  const openView = useOpenView();
  const { data: here } = useQuery(useGithubQueries().here(githubRepo));
  const ticket = jira && pullTicket(pull, jira.board.projectKeys);

  const worktrees = useLinkedWorktrees(
    ({ branch }) => pull.repository === here && branch === pull.branch,
  );

  return [
    ...(ticket ? [{ label: 'Ticket', text: ticket, run: () => openView(jira.view(ticket)) }] : []),
    ...worktrees,
  ];
};

type ShownPullProps = {
  repo: string;
  shown: GithubPullChecks;
  detail?: GithubPullPage;
  error: Error | null;
};

const ShownPull = ({ repo, shown, detail, error }: ShownPullProps) => {
  const { pull, checks } = shown;
  const id = `#${pull.number}`;
  const tabs = useTab(id, TABS);
  const changes = tabs.shown === 'Changes';
  const overview = useOverviewRows({ repo, checks, detail, error });
  const files = useChangeRows({ repo, number: pull.number, shown: changes });

  return (
    <ItemPane
      id={id}
      title={pull.title}
      note={id}
      facts={usePullFacts(shown)}
      links={usePullLinks(pull)}
      tabs={tabs}
      rows={changes ? files : overview}
      acts={usePullActs(pull)}
    />
  );
};

type PullPaneProps = {
  repo: string;
  number: number;
  listed?: GithubPullChecks;
};

export const PullPane = ({ repo, number, listed }: PullPaneProps) => {
  const { data, error } = useQuery(useGithubQueries().pull(repo, number, listed !== undefined));

  const shown = data ?? listed;

  if (shown) return <ShownPull {...{ repo, shown, detail: data, error }} />;

  return <Says text={error?.message ?? `Reading #${number}...`} failed={error !== null} />;
};
