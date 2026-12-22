import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { usePage, usePageStore } from '@visor/cli-shared/page/store';
import { showPopup } from '@visor/cli-shared/popup/page-popups';

import { RepositoryPicker } from './RepositoryPicker';

const PICK = 'repository';

export const useRepository = () => {
  const fixed = useApp().definition.githubRepo;
  const { pick } = usePageStore().getState();
  const picked = usePage((state) => state.picks[PICK]);
  const here = useQuery(useGithubQueries().here(fixed));
  const repo = picked ?? here.data;

  const choose = () =>
    showPopup(<RepositoryPicker current={repo} onPick={(name) => pick(PICK, name)} />);

  return { repo, error: picked ? null : here.error, choose: fixed ? undefined : choose };
};
