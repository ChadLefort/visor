import type { GithubPullChecks } from '@visor/cli-shared/features/github/api';
import { checkColor } from '@visor/cli-shared/features/github/status';
import type { Fact } from '@visor/cli-shared/page/ItemPane';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useStageColor } from '@visor/cli-shared/theme/stage-color';
import { CHECK_STATE } from '@visor/shared/ci/checks';
import { pullConflicts } from '@visor/shared/github/github-stage';

export const usePullFacts = ({ pull, changedFiles }: GithubPullChecks): Fact[] => {
  const hex = useHex();
  const stageColor = useStageColor();
  const files = changedFiles === 1 ? 'file' : 'files';

  return [
    ...(pullConflicts(pull) ? [{ text: `Conflicts with ${pull.base}`, color: hex.error }] : []),
    ...(pull.checks === 'none'
      ? []
      : [
          {
            text: `Checks ${CHECK_STATE[pull.checks].label.toLowerCase()}`,
            color: checkColor(hex, pull.checks),
          },
        ]),
    { text: pull.statusLabel, color: stageColor(pull.stage) },
    { text: pull.branch, color: hex.blue },
    { text: `+${pull.additions} −${pull.deletions} in ${changedFiles} ${files}` },
    ...(pull.author ? [{ text: pull.author }] : []),
  ];
};
