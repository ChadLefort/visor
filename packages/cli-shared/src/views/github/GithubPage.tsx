import { headingOf, sharedSections } from '@visor/cli-shared/app/sections';
import { Line } from '@visor/cli-shared/components/Line';
import { ListPane, useChosen } from '@visor/cli-shared/page/ListPane';
import { Page } from '@visor/cli-shared/page/Page';
import { usePageStore } from '@visor/cli-shared/page/store';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { GithubSearch } from './GithubSearch';
import { RunPane } from './job/RunPane';
import { PullPane } from './pull/PullPane';
import { useGithubList } from './useGithubList';
import { useRefresh } from './useRefresh';
import { useRepository } from './useRepository';

const RepositoryName = ({ name }: { name: string }) => {
  const hex = useHex();

  return (
    <Line fg={hex.secondary}>
      {icons.github}
      {`  ${name}`}
    </Line>
  );
};

export const GithubPage = ({ onBack }: { onBack: () => void }) => {
  const { repo, error, choose } = useRepository();
  const groups = useGithubList(repo);
  const list = `github ${repo}`;
  const chosen = useChosen(list, groups);
  const refresh = useRefresh(repo);
  const { pick, focus } = usePageStore().getState();

  const find = () =>
    showPopup(
      <GithubSearch
        groups={groups}
        onPick={(id) => {
          pick(list, id);
          focus('item');
        }}
      />,
    );

  const lost = {
    ...headingOf(sharedSections.github),
    id: 'lost',
    items: [],
    says: { text: `No GitHub repository here. ${error?.message}`, failed: true },
  };

  return (
    <Page
      onBack={onBack}
      list={
        <ListPane
          name={list}
          above={
            choose && repo ? { id: 'repository', start: <RepositoryName name={repo} /> } : undefined
          }
          groups={error ? [lost] : groups}
          moves={[
            chosen ? { key: '/', label: 'Find', run: find } : refresh,
            ...(choose ? [{ key: 'R', label: 'Repository', run: choose }] : []),
          ]}
        />
      }
    >
      {repo && chosen?.kind === 'pull' && (
        <PullPane
          key={chosen.id}
          repo={repo}
          number={chosen.pull.pull.number}
          listed={chosen.pull}
        />
      )}
      {chosen?.kind === 'run' && <RunPane key={chosen.id} run={chosen.run} />}
    </Page>
  );
};
