import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import type { GithubPullPage } from '@visor/cli-shared/features/github/api';
import { githubCheckToItem, passedChecks } from '@visor/cli-shared/features/github/presenters';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export const GithubPRChecksView = ({
  pr,
  onBack,
  onSelectCheck,
}: {
  pr: GithubPullPage;
  onBack: () => void;
  onSelectCheck: (value: string) => void;
}) => {
  const hex = useHex();

  const checkItems = pr.checks.map((check) => githubCheckToItem(hex, check));

  return (
    <box flexDirection="column" flexGrow={1} gap={1}>
      <Header
        icon={icons.github}
        title={`#${pr.pull.number} Checks (${passedChecks(pr.checks)} passed)`}
      />
      <FuzzySelect
        onBack={onBack}
        items={checkItems}
        onSelect={(value) => {
          onSelectCheck(value);
        }}
        placeholder="Filter checks..."
        hideArrow
      />
    </box>
  );
};
