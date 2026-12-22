import { useApp } from '@visor/cli-shared/app/context';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';

import { AgentView } from '../agent-view/AgentView';
import { conversationActions } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
import { useLiveConversation } from '../backend/live';
import { useRun } from '../backend/useRun';
import { useTitleEditor } from '../chat-actions/useTitleEditor';
import { useCouncil } from '../council/useCouncil';
import type { CouncilDraft } from '../council/useCouncil';
import { Details } from '../details/Details';
import { DiffView } from '../details/DiffView';
import { Dock } from '../dock/Dock';
import { approvalButton, hasRows } from '../dock/dock-list';
import type { DockList } from '../dock/dock-list';
import { useDockKeys } from '../dock/useDockKeys';
import { ChatHeader } from '../facts/ChatHeader';
import { useGit } from '../git/useGit';
import type { Git } from '../git/useGit';
import { HunkView } from '../hunks/HunkView';
import { useAttachments } from '../images/useAttachments';
import { Hints } from '../keys/Hints';
import { usePaneHints } from '../keys/keys';
import { useCommentEditor } from '../review/useCommentEditor';
import { useSplit } from '../runs/useSplit';
import type { SplitDraft } from '../runs/useSplit';
import type { ChatLayout } from '../screen/layout';
import { draftKeyOf, useChat } from '../screen/store';
import { useDrawn } from '../screen/useDrawn';
import type { Earlier } from '../transcript/EarlierMessages';
import { Transcript } from '../transcript/Transcript';
import { Trouble } from '../trouble/Trouble';
import type { TroubleProps } from '../trouble/Trouble';
import { SidePanel } from '../window/SidePanel';
import { useTodoEditor } from '../work/useTodoEditor';
import { Composing } from './Composing';
import { composerHints } from './conversation-hints';
import { conversationView, openedAgent } from './conversation-view';
import type { ConversationView } from './conversation-view';
import { Editing } from './Editing';
import { stopAction } from './interrupt';
import type { InterruptOptions } from './interrupt';
import { Overlays } from './Overlays';
import { useConversationKeys } from './useConversationKeys';
import { useDockLists } from './useDockLists';
import { useEarlierMessages } from './useEarlierMessages';

type MiddleProps = {
  snapshot: ConversationSnapshot;
  view: ConversationView;
  opened: ReturnType<typeof openedAgent>;
  earlier: Earlier;
  layout: ChatLayout;
  lists: readonly DockList[];
  git: Git;
};

const Middle = ({ snapshot, view, opened, earlier, layout, lists, git }: MiddleProps) => {
  const { agent, beside, title } = opened;
  const diff = useChat((state) => state.diff);
  const { key, status, updatedAt } = snapshot.ticket;
  const turn = `${status} ${updatedAt}`;

  if (diff?.side && diff.path) {
    return (
      <HunkView
        key={`${diff.side} ${diff.path}`}
        {...{ chat: key, turn, git, path: diff.path, side: diff.side }}
        width={layout.columnWidth}
      />
    );
  }

  if (diff) {
    return (
      <DiffView
        key={`${diff.scope} ${diff.commit} ${diff.path}`}
        ticket={snapshot.ticket}
        turn={turn}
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
        agents={beside}
        title={title}
        narrow={layout.narrow}
      />
    );
  }

  return (
    <Transcript
      source={view.source}
      waiting={view.waiting}
      agents={view.agents}
      earlier={earlier}
      below={lists.length ? 'dock' : 'composer'}
      narrow={layout.narrow}
      empty="Say something to begin."
    />
  );
};

type ConversationHintsProps = InterruptOptions & { width: number };

const ConversationHints = ({ width, ...options }: ConversationHintsProps) => {
  const state = useChat((current) => current);
  const everywhere = usePaneHints('conversation', state);
  const pane = usePaneHints(state.pane, state);
  const hints = state.pane === 'composer' ? composerHints(state, options, pane) : pane;

  return <Hints hints={[...everywhere, ...hints]} width={width} />;
};

type EditorOptions = {
  ticket: Ticket;
  actions: ConversationActions;
  split: SplitDraft;
  council: CouncilDraft;
  git: Git;
};

const useEditor = ({ ticket, actions, split, council, git }: EditorOptions) => {
  const editing = useChat((state) => state.editing);
  const todoEditor = useTodoEditor();
  const title = useTitleEditor(ticket, actions);
  const commentEditor = useCommentEditor(ticket);

  if (!editing) return undefined;

  if (editing.what === 'comment') return commentEditor.comment(editing);

  const { what, id } = editing;

  if (what === 'commit') return git.editor;

  if (what === 'review') return commentEditor.review;

  if (what === 'title') return title;

  if (what === 'todo' || what === 'due') return todoEditor(editing);

  return what === 'part' ? split.editor(id) : council.editor(what, id);
};

type DetailsPanelProps = { snapshot: ConversationSnapshot; layout: ChatLayout; git: Git };

const DetailsPanel = ({ snapshot, layout, git }: DetailsPanelProps) => (
  <SidePanel side="right" place={layout.details} width={layout.detailsWidth}>
    <Details snapshot={snapshot} width={layout.detailsWidth} git={git} />
  </SidePanel>
);

type InterruptsOptions = Pick<MiddleProps, 'snapshot' | 'view'> &
  Pick<InterruptOptions, 'agent' | 'editor'> & { actions: ConversationActions };

const useInterrupts = ({ snapshot, view, actions, agent, editor }: InterruptsOptions) => {
  const run = useRun();
  const { ticket, permission } = snapshot;
  const stopping = stopAction(view, actions);
  const { clear } = useAttachments(draftKeyOf({ key: ticket.key, agent: agent?.id }));

  return {
    asking: !agent && Boolean(view.question ?? permission),
    editor,
    stop: stopping && (() => run(stopping)),
    clear,
  };
};

type DockOptions = {
  ticket: Ticket;
  actions: ConversationActions;
  lists: readonly DockList[];
  member?: string;
  asking: boolean;
};

const useDock = ({ ticket, actions, lists, member, asking }: DockOptions) => {
  const run = useRun();

  useDrawn({ dock: hasRows(lists), member, asking });

  return {
    approval: approvalButton(ticket, () => run(() => actions.approve(ticket.stage))),
    lists,
  };
};

type OpenConversationProps = TroubleProps & { layout: ChatLayout; leave: () => void };

const OpenConversation = ({ connection, layout, leave, ...props }: OpenConversationProps) => {
  const hex = useHex();
  const { chats } = useApp();

  const { snapshot, earlier } = useEarlierMessages(props.snapshot);
  const { ticket } = snapshot;
  const actions = conversationActions(chats, ticket.key);
  const view = conversationView(snapshot);
  const openAgent = useChat((state) => state.agent);
  const opened = openedAgent(view, openAgent);
  const { agent, member } = opened;

  const split = useSplit(snapshot, actions);
  const council = useCouncil(snapshot, actions);
  const git = useGit(ticket, layout.details !== 'hidden');
  const width = layout.columnWidth;
  const lists = useDockLists({ snapshot, view, actions, split, council, scope: git.scope, width });
  const editor = useEditor({ ticket, actions, split, council, git });

  const interrupts = useInterrupts({ snapshot, view, actions, agent, editor });

  const dock = useDock({ ticket, actions, lists, member, asking: interrupts.asking });

  useConversationKeys({ opened, dock, ...interrupts });
  useDockKeys(dock);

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
          <Middle {...{ snapshot, view, opened, earlier, layout, lists, git }} />
          <Trouble snapshot={snapshot} connection={connection} />
          {!agent && <Dock {...{ snapshot, dock, layout }} />}
          {editor && <Editing editor={editor} layout={layout} />}
          {!editor && !agent?.council && (
            <Composing
              {...{ snapshot, view, agent, actions, layout, leave }}
              stop={interrupts.stop}
              ask={lists.find((list) => list.ask)?.ask}
            />
          )}
          <ConversationHints {...interrupts} agent={agent} width={layout.columnWidth - 2} />
        </box>
        <DetailsPanel {...{ snapshot, layout, git }} />
      </box>
      <Overlays {...{ snapshot, actions, split, council, git }} />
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
