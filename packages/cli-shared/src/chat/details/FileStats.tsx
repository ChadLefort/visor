import type { PatchFile } from '@visor/cli-shared/code/patch-files';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export const FileStats = ({ file }: { file: PatchFile }) => {
  const hex = useHex();

  return (
    <text flexShrink={0}>
      {file.added > 0 && <span fg={hex.success}>{`+${file.added}`}</span>}
      {file.removed > 0 && <span fg={hex.error}>{` −${file.removed}`}</span>}
      {file.from && <span fg={hex.muted}> moved</span>}
      {file.binary && <span fg={hex.muted}> binary</span>}
      {file.untracked && <span fg={hex.success}>{`${icons.plus} new`}</span>}
    </text>
  );
};
