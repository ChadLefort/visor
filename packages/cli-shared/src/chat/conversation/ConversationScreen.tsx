import { useApp } from '@visor/cli-shared/app/context';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { AgentView } from '../agents/AgentView';
import { conversationActions } from '../backend/actions';
import { useLiveConversation } from '../backend/live';
import type { Connection } from '../backend/live';
import { Details } from '../details/Details';
import { DiffView } from '../details/DiffView';
import { Dock } from '../dock/Dock';
import { dockPlace } from '../dock/dock-list';
import type { DockList } from '../dock/dock-list';
import { useDockKeys } from '../dock/useDockKeys';
import { useSplit } from '../runs/useSplit';
import { useChat } from '../screen/store';
import { Transcript } from '../transcript/Transcript';
import type { TranscriptSource } from '../transcript/transcript-rows';
import { transcriptTips } from '../transcript/transcript-tips';
import { ChatHeader } from '../window/ChatHeader';
import { Hints } from '../window/Hints';
import type { ChatLayout } from '../window/layout';
import { SidePanel } from '../window/SidePanel';
import { Composing } from './Composing';
import { conversationHints } from './conversation-hints';
import type { HintOptions } from './conversation-hints';
import { conversationView } from './conversation-view';
import type { ConversationView } from './conversation-view';
import { Editing } from './Editing';
import { Overlays } from './Overlays';
import { useConversationKeys } from './useConversationKeys';
import { useDockLists } from './useDockLists';
import { useRun } from './useRun';
import { useTakeBack } from './useTakeBack';

type TroubleProps = { snapshot: ConversationSnapshot; connection: Connection };

const Trouble = ({ snapshot, connection }: TroubleProps) => {
  const hex = useHex();
  const { failure, blocker, status } = snapshot.ticket;
  const wrong = failure?.message ?? (status === 'blocked' ? (blocker ?? 'Blocked') : undefined);

  if (connection.status === 'reconnecting') {
    return (
      <text fg={hex.warn} paddingX={1} flexShrink={0} wrapMode="word">
        {`${icons.warning}  Lost Visor, trying again. ${connection.error ?? ''}`}
      </text>
    );
  }

  return (
    wrong && (
      <text fg={hex.error} paddingX={1} flexShrink={0} wrapMode="word">
        {`${icons.warning}  ${wrong}`}
      </text>
    )
  );
};

type MiddleProps = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  agent?: StageAgentProgress;
  layout: ChatLayout;
  hasDock: boolean;
};

const Middle = ({ snapshot, view, agent, layout, hasDock }: MiddleProps) => {
  const diff = useChat((state) => state.diff);
  const { key, status, updatedAt } = snapshot.ticket;

  if (diff) {
    return (
      <DiffView
        key={`${diff.scope} ${diff.path}`}
        chat={key}
        turn={`${status} ${updatedAt}`}
        diff={diff}
      />
    );
  }

  if (agent) {
    return (
      <AgentView
        key={agent.id}
        chat={key}
        agent={agent}
        agents={view.agents}
        narrow={layout.narrow}
      />
    );
  }

  return (
    <Transcript
      source={view.source}
      waiting={view.waiting}
      agents={view.agents}
      below={hasDock ? 'dock' : 'composer'}
      narrow={layout.narrow}
      empty="Say something to begin."
    />
  );
};

type ConversationHintsProps = Omit<HintOptions, 'state' | 'tips'> & {
  source: TranscriptSource;
  lists: readonly DockList[];
  width: number;
};

const ConversationHints = ({ source, lists, width, ...options }: ConversationHintsProps) => {
  const state = useChat((current) => current);
  const { row, list } = dockPlace(lists, state.selected.dock);
  const dockTips = row?.tips ?? list?.tips ?? [];

  const tips =
    state.pane === 'transcript' && !options.agent ? transcriptTips(source, state) : dockTips;

  return <Hints hints={conversationHints({ ...options, state, tips })} width={width} />;
};

type OpenConversationProps = TroubleProps & { layout: ChatLayout; leave: () => void };

const OpenConversation = ({ snapshot, connection, layout, leave }: OpenConversationProps) => {
  const hex = useHex();
  const { chats } = useApp();
  const run = useRun();
  const openAgent = useChat((state) => state.agent);
  const editing = useChat((state) => state.editing);

  const { ticket, permission } = snapshot;
  const actions = conversationActions(chats, ticket.key);
  const view = conversationView(snapshot);
  const agent = view.agents.find(({ id }) => id === openAgent);

  const split = useSplit(snapshot, actions);
  const lists = useDockLists({ snapshot, view, actions, split, width: layout.columnWidth });
  const editor = editing && split.editor(editing.id);

  useConversationKeys({ ticket, view, agent, actions, lists });
  useDockKeys(lists);

  const takeBack = useTakeBack(ticket.key, actions);

  return (
    <box flexDirection="column" flexGrow={1}>
      <ChatHeader ticket={ticket} width={layout.chatWidth} />
      <box
        flexDirection="row"
        flexGrow={1}
        flexShrink={1}
        border={['top']}
        borderColor={hex.border}
      >
        <box flexDirection="column" flexGrow={1} width={layout.columnWidth} paddingLeft={1}>
          <Middle {...{ snapshot, view, agent, layout }} hasDock={lists.length > 0} />
          <Trouble snapshot={snapshot} connection={connection} />
          {!agent && (
            <Dock
              snapshot={snapshot}
              lists={lists}
              actions={actions}
              run={run}
              layout={layout}
              onTakeBack={takeBack}
            />
          )}
          {editor ? (
            <Editing editor={editor} layout={layout} />
          ) : (
            <Composing
              {...{ snapshot, view, agent, actions, layout, leave }}
              ask={lists.find((list) => list.ask)?.ask}
            />
          )}
          <ConversationHints
            running={agent ? agent.status === 'running' : view.source.running}
            asking={!agent && Boolean(view.question ?? permission)}
            agent={agent}
            source={view.source}
            lists={lists}
            stop={() => run(actions.stop)}
            width={layout.columnWidth - 2}
          />
        </box>
        <SidePanel side="right" place={layout.details} width={layout.detailsWidth}>
          <Details snapshot={snapshot} width={layout.detailsWidth} />
        </SidePanel>
      </box>
      <Overlays snapshot={snapshot} actions={actions} split={split} />
    </box>
  );
};

type ConversationScreenProps = { chat: string; layout: ChatLayout; leave: () => void };

export const ConversationScreen = ({ chat, layout, leave }: ConversationScreenProps) => {
  const hex = useHex();
  const { conversation, connection } = useLiveConversation(chat);

  if (conversation) {
    return (
      <OpenConversation
        snapshot={conversation}
        connection={connection}
        layout={layout}
        leave={leave}
      />
    );
  }

  return (
    <box flexGrow={1} alignItems="center" justifyContent="center">
      <text fg={connection.error ? hex.error : hex.muted} wrapMode="word">
        {connection.error ?? 'Opening the chat...'}
      </text>
    </box>
  );
};
