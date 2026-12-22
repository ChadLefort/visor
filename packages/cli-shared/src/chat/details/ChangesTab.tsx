import { Hints } from '@visor/cli-shared/components/Hints';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { AGENT_NOTE, operationWords } from '@visor/shared/git/action-words';
import { DEFAULT_SCOPE, scopeLabels } from '@visor/shared/git/diff-scopes';

import { FileName } from '../git/FileName';
import { operationMoves, panelMoves } from '../git/git-moves';
import type { Git } from '../git/useGit';
import { WorkingChanges } from '../git/WorkingChanges';
import { useChat, useChatStore } from '../screen/store';
import { useViewed } from '../viewed/useViewed';
import type { Viewed } from '../viewed/useViewed';
import { PanelList } from '../window/PanelList';
import { FileStats } from './FileStats';
import { useWorkspaceDiff } from './workspace-diff';

type ChangesProps = { chat: string; turn: string; width: number; git: Git };

type ComparedProps = Pick<ChangesProps, 'width' | 'git'> & {
  compared: ReturnType<typeof useWorkspaceDiff>;
  viewed: Viewed;
};

const STATS_WIDTH = 12;

const ComparedChanges = ({ compared, viewed, width, git }: ComparedProps) => {
  const store = useChatStore();
  const { scope } = git;
  const { data, error, isPending } = compared;
  const files = data?.files ?? [];

  const note = () => {
    if (isPending) return 'Reading the changes...';

    if (error) return error.message;

    if (data.reason) return data.reason;

    return files.length ? undefined : `Nothing differs, ${scopeLabels(scope).full.toLowerCase()}.`;
  };

  return (
    <PanelList
      note={note()}
      moves={(state, id) => [...panelMoves(git, state, id), ...viewed.moves(state, id)]}
      rows={files.map((file) => ({
        id: file.path,
        start: (
          <FileName path={file.path} width={width - STATS_WIDTH} viewed={viewed.has(file.path)} />
        ),
        end: <FileStats file={file} />,
        run: () => store.getState().openDiff({ scope, path: file.path }),
      }))}
    />
  );
};

const Stopped = ({ git, width }: Pick<ChangesProps, 'git' | 'width'>) => {
  const hex = useHex();
  const operation = git.status?.operation;

  if (!operation) return null;

  const { doing, stands } = operationWords(operation);

  return (
    <box flexDirection="column" flexShrink={0} paddingBottom={1}>
      <text fg={hex.warn} wrapMode="word" paddingX={1}>
        {doing}
        {operation.onto && <span fg={hex.text}>{` ${operation.onto}`}</span>}
        {stands}
      </text>
      <Hints hints={operationMoves(git)} width={width - 2} />
    </box>
  );
};

export const ChangesTab = (props: ChangesProps) => {
  const hex = useHex();
  const open = useChat((state) => state.open);
  const { chat, turn, git, width } = props;
  const compared = useWorkspaceDiff(chat, turn, git.scope);
  const viewed = useViewed(compared.data?.files ?? []);

  return (
    <>
      {git.status && git.status.agents.length > 0 && (
        <text fg={hex.warn} wrapMode="word" paddingX={1} paddingBottom={1} flexShrink={0}>
          {AGENT_NOTE}
        </text>
      )}
      <Stopped git={git} width={width} />
      <text paddingX={1} flexShrink={0} onMouseUp={press(() => open('compare'))}>
        <span fg={hex.secondary}>{scopeLabels(git.scope).full}</span>
        <span fg={hex.muted}>{'  v compares'}</span>
      </text>
      {viewed.total > 0 && (
        <text fg={hex.muted} paddingX={1} flexShrink={0}>
          {`${viewed.count} of ${viewed.total} viewed`}
        </text>
      )}
      {git.scope === DEFAULT_SCOPE ? (
        <WorkingChanges {...{ git, width, viewed }} />
      ) : (
        <ComparedChanges {...{ git, width, compared, viewed }} />
      )}
    </>
  );
};
