import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { insideRex } from '@visor/cli-shared/features/rex/rex';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { useOpenView } from '@visor/cli-shared/navigation/useOpenLink';
import type { GithubPull } from '@visor/shared/github/github';

import { useRefresh } from '../useRefresh';
import { usePullConfirms } from './usePullConfirms';

const useDiffTab = ({ number, base }: GithubPull) => {
  const { github } = useApp();
  const { toast } = useToast();

  return async () => {
    const result = await github.openDiff(number, base);

    if (result.ok) toast('Opened the diff in a new Rex tab', 'info');
    else toast(result.error, 'error');
  };
};

export const usePullActs = (pull: GithubPull): PaneMove[] => {
  const openView = useOpenView();
  const browse = useBrowse();
  const { approve, merge } = usePullConfirms(pull);
  const openDiff = useDiffTab(pull);
  const { number, repository, url, state, checks, standing } = pull;
  const mine = useQuery(useGithubQueries().mine(repository));
  const own = mine.data?.some((each) => each.pull.number === number);
  const maybeOwn = own ?? mine.isError;
  const refresh = useRefresh(repository);

  const chat = (text?: string) =>
    openView({ name: 'chat', fromMenu: true, about: { pull: url, text } });

  const shown: [when: boolean, move: PaneMove][] = [
    [!own && state === 'open', { key: 'a', label: 'Approve', run: approve }],
    [
      maybeOwn && checks === 'failed',
      {
        key: 'f',
        label: 'Fix the checks',
        run: () => chat(`Fix the failing checks on #${number}.`),
      },
    ],
    [maybeOwn && standing === 'ready', { key: 'm', label: 'Merge', run: merge }],
    [true, { key: 'c', label: 'Chat about it', run: () => chat() }],
    [true, { key: 'o', label: 'Browser', run: () => browse(url) }],
    [insideRex(), { key: 'd', label: 'Diff in Neovim', run: () => void openDiff() }],
    [true, refresh],
  ];

  return shown.flatMap(([when, move]) => (when ? move : []));
};
