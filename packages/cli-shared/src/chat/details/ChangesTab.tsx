import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { AGENT_NOTE, operationWords } from '@visor/shared/git/action-words';
import { DEFAULT_SCOPE, scopeLabels } from '@visor/shared/git/diff-scopes';

import { pressKey } from '../conversation/editor';
import { operationMoves, panelMoves } from '../git/git-moves';
import type { Git } from '../git/useGit';
import { WorkingChanges } from '../git/WorkingChanges';
import { useChat, useChatStore } from '../screen/store';
import { Hints } from '../window/Hints';
import { FileName } from './FileName';
import { FileStats } from './FileStats';
import { PanelList } from './PanelList';
import { useWorkspaceDiff } from './workspace-diff';

type ChangesProps = { chat: string; turn: string; width: number; git: Git };

const STATS_WIDTH = 12;

const ComparedChanges = ({ chat, turn, width, git }: ChangesProps) => {
  const store = useChatStore();
  const { scope } = git;
  const { data, error, isPending } = useWorkspaceDiff(chat, turn, scope);

  const note = () => {
    if (isPending) return 'Reading the changes...';

    if (error) return error.message;

    if (data.reason) return data.reason;

    return data.files.length
      ? undefined
      : `Nothing differs, ${scopeLabels(scope).full.toLowerCase()}.`;
  };

  return (
    <PanelList
      note={note()}
      onKey={(key, id) => pressKey(panelMoves(git, store, id), key)}
      rows={(data?.files ?? []).map((file) => ({
        id: file.path,
        start: <FileName path={file.path} width={width - STATS_WIDTH} />,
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
  const { git, width } = props;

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
      {git.scope === DEFAULT_SCOPE ? (
        <WorkingChanges git={git} width={width} />
      ) : (
        <ComparedChanges {...props} />
      )}
    </>
  );
};
