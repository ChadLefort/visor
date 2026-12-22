import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import { commitScope } from '@visor/shared/git/diff-scopes';

import { pressKey } from '../conversation/editor';
import { PanelList } from '../details/PanelList';
import type { PanelRow } from '../details/PanelList';
import { panelMoves } from '../git/git-moves';
import type { Git } from '../git/useGit';
import { useChatStore } from '../screen/store';
import type { MoreToRead } from '../window/useScrollRead';
import { MORE_COMMITS } from './commit-moves';
import { useCommits } from './useCommits';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const age = (date: string) => {
  const passed = Math.max(0, Date.now() - Date.parse(date));

  if (passed < HOUR) return `${Math.floor(passed / MINUTE)}m`;

  return passed < DAY ? `${Math.floor(passed / HOUR)}h` : `${Math.floor(passed / DAY)}d`;
};

type HistoryProps = { chat: string; git: Git };

const Later = ({ children }: { children: string }) => (
  <text fg={useHex().muted} wrapMode="word">
    {children}
  </text>
);

const laterRows = ({ more, loading, error, show }: MoreToRead): PanelRow[] => {
  if (loading) return [{ id: MORE_COMMITS, start: <Later>Reading more commits...</Later> }];

  if (!more || !error) return [];

  const note = `${error.message} Press Enter to try again.`;

  return [{ id: MORE_COMMITS, start: <Later>{note}</Later>, run: show }];
};

export const HistoryTab = ({ chat, git }: HistoryProps) => {
  const hex = useHex();
  const store = useChatStore();
  const { openDiff, open } = store.getState();
  const { status } = git;
  const { rows, isPending, later, ...commits } = useCommits({ chat, status });
  const error = status ? commits.error : git.error;

  const note = () => {
    if (rows.length) return undefined;

    if (error) return error.message;

    return isPending ? 'Reading the history...' : 'No commits yet.';
  };

  return (
    <PanelList
      note={note()}
      later={later}
      onKey={(key, id) => pressKey(panelMoves(git, store, id), key)}
      rows={[
        ...rows.map(({ id, short, subject, date, pills, own }) => ({
          id,
          start: (
            <Line>
              <span fg={own ? hex.primary : hex.muted}>{own ? '● ' : '○ '}</span>
              <span fg={hex.warn}>{`${short} `}</span>
              {pills
                .filter(({ kind }) => kind === 'branch' || kind === 'tag')
                .map(({ name }) => (
                  <span key={name} fg={hex.info}>
                    {`${name} `}
                  </span>
                ))}
              <span fg={hex.text}>{subject}</span>
            </Line>
          ),
          end: (
            <text fg={hex.muted} flexShrink={0}>
              {age(date)}
            </text>
          ),
          run: () => openDiff({ scope: commitScope(id), commit: id }),
          menu: () => open('commit-menu', id),
        })),
        ...(rows.length ? laterRows(later) : []),
      ]}
    />
  );
};
