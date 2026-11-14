import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type GithubDiffStatsProps = {
  additions: number;
  deletions: number;
  changedFiles: number;
};

export const GithubDiffStats = ({ additions, deletions, changedFiles }: GithubDiffStatsProps) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={2}>
      <text fg={hex.success}>
        {icons.linesAdd} {additions}
      </text>
      <text fg={hex.error}>
        {icons.linesDel} {deletions}
      </text>
      <text fg={hex.warn}>
        {icons.filesChanged} {changedFiles}
      </text>
    </box>
  );
};
