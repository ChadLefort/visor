import { Line } from '@visor/cli-shared/components/Line';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { useHex } from '@visor/cli-shared/theme/colors';
import { commitScope } from '@visor/shared/git/diff-scopes';

import { MORE_COMMITS } from '../git/commit-moves';
import { panelMoves } from '../git/git-moves';
import type { Git } from '../git/useGit';
import { useChatStore } from '../screen/store';
import { PanelList } from '../window/PanelList';
import type { PanelRow } from '../window/PanelList';
import type { MoreToRead } from '../window/useScrollRead';
import { useCommits } from './useCommits';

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
      moves={(state, id) => panelMoves(git, state, id)}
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
              {relativeTime(date).replace(' ago', '')}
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
