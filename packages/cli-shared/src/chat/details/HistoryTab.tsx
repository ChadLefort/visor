import { Line } from '@visor/cli-shared/components/Line';
import { useHex } from '@visor/cli-shared/theme/colors';
import { commitScope } from '@visor/shared/git/diff-scopes';

import { useChat } from '../screen/store';
import { PanelList } from './PanelList';
import { useHistory } from './workspace-diff';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const age = (date: string) => {
  const passed = Math.max(0, Date.now() - Date.parse(date));

  if (passed < HOUR) return `${Math.floor(passed / MINUTE)}m`;

  return passed < DAY ? `${Math.floor(passed / HOUR)}h` : `${Math.floor(passed / DAY)}d`;
};

export const HistoryTab = ({ chat, turn }: { chat: string; turn: string }) => {
  const hex = useHex();
  const openDiff = useChat((state) => state.openDiff);
  const { data, error, isPending } = useHistory(chat, turn);

  const note = () => {
    if (isPending) return 'Reading the history...';

    if (error) return error.message;

    return data.rows.length ? undefined : 'No commits yet.';
  };

  return (
    <PanelList
      note={note()}
      rows={(data?.rows ?? []).map(({ id, short, subject, date, pills, own }) => ({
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
        run: () => openDiff({ scope: commitScope(id) }),
      }))}
    />
  );
};
