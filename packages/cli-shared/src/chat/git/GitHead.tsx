import { Hints } from '@visor/cli-shared/components/Hints';
import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { checkoutName } from '@visor/shared/git/panel-actions';

import { useChatStore } from '../screen/store';
import { movesFiles } from './changed-files';
import { branchMoves } from './git-moves';
import type { Git } from './useGit';

export const GitHead = ({ git, width }: { git: Git; width: number }) => {
  const hex = useHex();
  const store = useChatStore();
  const { status, running } = git;

  if (!status) return null;

  const { upstream } = status;
  const busy = running && !movesFiles(running);

  return (
    <box flexDirection="column" flexShrink={0} paddingBottom={1}>
      <box flexDirection="row" justifyContent="space-between" gap={1} paddingX={1}>
        <Line fg={hex.text}>
          <span fg={hex.secondary}>{`${icons.gitBranch} `}</span>
          {checkoutName(status)}
        </Line>
        <text flexShrink={0} fg={hex.muted}>
          {busy && 'Running...'}
          {!busy && upstream && (
            <>
              <span fg={upstream.ahead ? hex.success : hex.muted}>{`↑${upstream.ahead}`}</span>
              <span fg={upstream.behind ? hex.warn : hex.muted}>{` ↓${upstream.behind}`}</span>
            </>
          )}
        </text>
      </box>
      <Hints hints={branchMoves(git, store.getState())} width={width - 2} />
    </box>
  );
};
