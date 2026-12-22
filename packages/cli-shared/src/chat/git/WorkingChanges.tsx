import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import { CHANGE_LETTERS } from '@visor/shared/git/git';
import type { GitFileChange, GitStatus } from '@visor/shared/git/git';

import { pressKey } from '../conversation/editor';
import { FileName } from '../details/FileName';
import { PanelList } from '../details/PanelList';
import type { PanelRow } from '../details/PanelList';
import { useChatStore } from '../screen/store';
import { cleanNote, filesOn } from './changed-files';
import type { ChangedFile } from './changed-files';
import { panelMoves, stageAll, toggleStaged } from './git-moves';
import type { Git } from './useGit';

type SideProps = { git: Git; side: ChangedFile['side']; count: number };

const SideName = ({ side, count }: Omit<SideProps, 'git'>) => {
  const hex = useHex();

  return (
    <text fg={hex.blue}>
      {side === 'staged' ? 'Staged' : 'Unstaged'}
      <span fg={hex.muted}>{` ${count}`}</span>
    </text>
  );
};

const AllButton = ({ git, side }: Omit<SideProps, 'count'>) => {
  const { label, run } = stageAll(git, side);

  return (
    <text fg={useHex().secondary} flexShrink={0} onMouseUp={press(run)}>
      {label}
    </text>
  );
};

const StageMark = ({ git, file }: { git: Git; file: ChangedFile }) => {
  const hex = useHex();
  const store = useChatStore();
  const staged = file.side === 'staged';

  return (
    <text
      fg={staged ? hex.success : hex.muted}
      flexShrink={0}
      onMouseUp={press(() => toggleStaged(git, store.getState(), file))}
    >
      {`${staged ? icons.checkmark : icons.circle} `}
    </text>
  );
};

const ChangeStats = ({ added, removed, change }: GitFileChange) => {
  const hex = useHex();

  return (
    <text flexShrink={0}>
      {added ? <span fg={hex.success}>{`+${added} `}</span> : null}
      {removed ? <span fg={hex.error}>{`−${removed} `}</span> : null}
      <span fg={change === 'conflicted' ? hex.error : hex.muted}>{CHANGE_LETTERS[change]}</span>
    </text>
  );
};

const STATS_WIDTH = 16;

type SideRowsOptions = SideProps & {
  status: GitStatus;
  width: number;
  open: (path: string) => void;
};

const sideRows = ({ git, status, side, count, width, open }: SideRowsOptions): PanelRow[] => {
  if (!count) return [];

  return [
    {
      id: side,
      start: <SideName side={side} count={count} />,
      end: <AllButton git={git} side={side} />,
    },
    ...filesOn(status, side).map((each) => ({
      id: each.id,
      start: (
        <box flexDirection="row" flexShrink={1}>
          <StageMark git={git} file={each} />
          <FileName path={each.file.path} width={width - STATS_WIDTH} />
        </box>
      ),
      end: <ChangeStats {...each.file} />,
      run: () => open(each.file.path),
    })),
  ];
};

export const WorkingChanges = ({ git, width }: { git: Git; width: number }) => {
  const store = useChatStore();
  const { status, error } = git;

  const note = () => {
    if (!status) return error?.message ?? 'Reading the changes...';

    return status.staged.length + status.unstaged.length ? undefined : cleanNote(status);
  };

  const open = (path: string) => store.getState().openDiff({ scope: DEFAULT_SCOPE, path });

  const rows = (side: ChangedFile['side']) =>
    status ? sideRows({ git, status, side, count: status[side].length, width, open }) : [];

  return (
    <PanelList
      note={note()}
      rows={[...rows('staged'), ...rows('unstaged')]}
      onKey={(key, id) => pressKey(panelMoves(git, store, id), key)}
    />
  );
};
