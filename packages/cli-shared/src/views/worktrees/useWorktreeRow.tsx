import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useBrowse } from '@visor/cli-shared/chat/backend/useBrowse';
import { useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import type { RoutedWorktree, ServiceRoute } from '@visor/cli-shared/features/worktrees/overview';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { RowName } from '@visor/cli-shared/page/RowName';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { providerColors, useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { pullTicket } from '@visor/shared/github/github';

import { outcomeRows } from './outcome-rows';
import type { Run } from './useRuns';
import { useWorktreeMoves } from './useWorktreeMoves';
import { PullWord, ServiceLog, ServiceState, WorktreeFacts, WorktreeState } from './WorktreeLines';

const useWorktreeLinks = (worktrees: readonly RoutedWorktree[]) => {
  const hex = useHex();
  const { jira, githubRepo } = useApp().definition;
  const openView = useOpenView();
  const queries = useGithubQueries();
  const { data: repo } = useQuery(queries.here(githubRepo));
  const branches = worktrees.map(({ branch }) => branch);

  const pulls = useQuery({
    ...queries.branchPulls(repo ?? '', branches),
    enabled: repo !== undefined && branches.length > 0,
  });

  return ({ path, branch }: RoutedWorktree) => {
    const pull = pulls.data?.[branch];
    const ticket = jira && pullTicket({ branch, title: '' }, jira.board.projectKeys);

    const rows: PageRow[] = [
      ...(repo && pull
        ? [
            {
              id: `${path} pull`,
              start: (
                <RowName
                  icon={icons.pullRequest}
                  color={hex.purple}
                  label="Pull request"
                  rest={`#${pull.number}`}
                />
              ),
              end: <PullWord pull={pull} />,
              run: () => openView({ name: 'github-pr-detail', repo, prNumber: pull.number }),
            },
          ]
        : []),
      ...(ticket
        ? [
            {
              id: `${path} ticket`,
              start: (
                <RowName
                  icon={icons.jira}
                  color={providerColors.jira}
                  label="Ticket"
                  rest={ticket}
                />
              ),
              run: () => openView(jira.view(ticket)),
            },
          ]
        : []),
    ];

    return { pull, ticket, rows };
  };
};

const insideOf = ({ path, mode }: RoutedWorktree, { service, server, pid }: ServiceRoute) => {
  if (server === 'terminal') {
    return <Says text={`A terminal runs it, process ${pid}. Stop it there.`} />;
  }

  return server && mode !== 'container' ? <ServiceLog path={path} service={service} /> : undefined;
};

const useServiceRow = () => {
  const hex = useHex();
  const browse = useBrowse();

  return (worktree: RoutedWorktree, route: ServiceRoute, moves: readonly Move[]): PageRow => {
    const { path, status } = worktree;
    const { service, host, server } = route;
    const port = status?.services.find((endpoint) => endpoint.service === service)?.port;

    return {
      id: `${path} ${service}`,
      start: (
        <RowName
          icon={icons.globe}
          color={server ? hex.success : hex.muted}
          label={service}
          rest={server && host}
        />
      ),
      end: <ServiceState service={route} port={port} />,
      inside: insideOf(worktree, route),
      moves: [
        ...moves,
        ...(server && host
          ? [{ key: 'o', label: 'Browser', run: () => browse(`http://${host}`) }]
          : []),
      ],
    };
  };
};

type WorktreeRowOptions = { run?: Run; opened: boolean };

export const useWorktreeRow = (worktrees: readonly RoutedWorktree[]) => {
  const hex = useHex();
  const linksOf = useWorktreeLinks(worktrees);
  const serviceRow = useServiceRow();
  const { worktreeMoves, serviceMoves } = useWorktreeMoves();

  return (worktree: RoutedWorktree, { run, opened }: WorktreeRowOptions): PageRow => {
    const { path, name, branch, mode, services } = worktree;
    const { pull, ticket, rows } = linksOf(worktree);
    const busy = run?.doing !== undefined;
    const up = services.some(({ server }) => server);

    return {
      id: path,
      start: (
        <RowName
          icon={mode === 'container' ? icons.docker : icons.worktree}
          color={up ? hex.success : hex.muted}
          label={name}
          rest={branch === name ? undefined : branch}
        />
      ),
      end: <WorktreeState worktree={worktree} run={run} pull={pull} />,
      opened: opened || run?.failure !== undefined,
      moves: busy ? [] : worktreeMoves(worktree, ticket),
      rows: [
        { id: `${path} facts`, start: <WorktreeFacts worktree={worktree} /> },
        ...outcomeRows(path, run),
        ...services.map((route) =>
          serviceRow(worktree, route, busy ? [] : serviceMoves(worktree, route)),
        ),
        ...rows,
      ],
    };
  };
};
