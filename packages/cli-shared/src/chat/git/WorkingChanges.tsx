import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { SIDE_NAMES } from '@visor/shared/git/change-offers';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import { CHANGE_LETTERS } from '@visor/shared/git/git';
import type { GitFileChange, GitStatus } from '@visor/shared/git/git';

import { useChatStore } from '../screen/store';
import type { Viewed } from '../viewed/useViewed';
import { PanelList } from '../window/PanelList';
import type { PanelRow } from '../window/PanelList';
import { chosenFile, cleanNote, filesOn } from './changed-files';
import type { ChangedFile } from './changed-files';
import { FileName } from './FileName';
import { panelMoves, stageAll, toggleStaged } from './git-moves';
import type { Git } from './useGit';

type SideProps = { git: Git; side: ChangedFile['side']; count: number };

const SideName = ({ side, count }: Omit<SideProps, 'git'>) => {
  const hex = useHex();

  return (
    <text fg={hex.blue}>
      {SIDE_NAMES[side]}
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

  if (git.isPicked(file)) {
    return (
      <text fg={hex.primary} flexShrink={0} onMouseUp={press(() => git.pick(file))}>
        {`${icons.circleFilled} `}
      </text>
    );
  }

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
  viewed: Viewed;
  open: (path: string) => void;
  menu: () => void;
};

const sideRows = ({
  git,
  status,
  side,
  count,
  width,
  viewed,
  open,
  menu,
}: SideRowsOptions): PanelRow[] => {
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
          <FileName
            path={each.file.path}
            width={width - STATS_WIDTH}
            viewed={viewed.has(each.file.path)}
          />
        </box>
      ),
      end: <ChangeStats {...each.file} />,
      run: () => open(each.file.path),
      menu,
    })),
  ];
};

type WorkingChangesProps = { git: Git; width: number; viewed: Viewed };

export const WorkingChanges = ({ git, width, viewed }: WorkingChangesProps) => {
  const store = useChatStore();
  const { status, error } = git;

  const note = () => {
    if (!status) return error?.message ?? 'Reading the changes...';

    return status.staged.length + status.unstaged.length ? undefined : cleanNote(status);
  };

  const open = (path: string) => store.getState().openDiff({ scope: DEFAULT_SCOPE, path });

  const menu = () => store.getState().open('git-menu');

  const rows = (side: ChangedFile['side']) =>
    status
      ? sideRows({
          git,
          status,
          side,
          count: status[side].length,
          width,
          viewed,
          open,
          menu,
        })
      : [];

  return (
    <PanelList
      note={note()}
      rows={[...rows('staged'), ...rows('unstaged')]}
      moves={(state, id) => [
        ...panelMoves(git, state, id),
        ...viewed.moves(state, status && chosenFile(status, id)?.file.path),
      ]}
    />
  );
};
