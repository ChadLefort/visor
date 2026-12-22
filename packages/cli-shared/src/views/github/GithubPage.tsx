import { Line } from '@visor/cli-shared/components/Line';
import { ListPane, useChosen } from '@visor/cli-shared/page/ListPane';
import { Page } from '@visor/cli-shared/page/Page';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { RunPane } from './job/RunPane';
import { PullPane } from './pull/PullPane';
import { useGithubList } from './useGithubList';
import { useRepository } from './useRepository';

const LIST = 'github';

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
  const chosen = useChosen(LIST, groups);

  const lost = {
    id: 'lost',
    label: 'GitHub',
    items: [],
    says: { text: `No GitHub repository here. ${error?.message}`, failed: true },
  };

  return (
    <Page
      onBack={onBack}
      list={
        <ListPane
          name={LIST}
          above={
            choose && repo ? { id: 'repository', start: <RepositoryName name={repo} /> } : undefined
          }
          groups={error ? [lost] : groups}
          moves={choose && [{ key: 'R', label: 'Repository', run: choose }]}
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
