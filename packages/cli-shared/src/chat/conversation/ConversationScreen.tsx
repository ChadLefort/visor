import { useApp } from '@visor/cli-shared/app/context';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';

import { AgentView } from '../agents/AgentView';
import { conversationActions } from '../backend/actions';
import type { ConversationActions } from '../backend/actions';
import { useLiveConversation } from '../backend/live';
import { useTitleEditor } from '../chat-actions/useTitleEditor';
import { useCouncil } from '../council/useCouncil';
import type { CouncilDraft } from '../council/useCouncil';
import { Details } from '../details/Details';
import { DiffView } from '../details/DiffView';
import { Dock } from '../dock/Dock';
import { dockPlace } from '../dock/dock-list';
import type { DockList } from '../dock/dock-list';
import { useDockKeys } from '../dock/useDockKeys';
import { tabMoves } from '../git/git-moves';
import { useGit } from '../git/useGit';
import type { Git } from '../git/useGit';
import { HunkView } from '../hunks/HunkView';
import { useQuote } from '../quote/useQuote';
import { useCommentEditor } from '../review/useCommentEditor';
import { useSplit } from '../runs/useSplit';
import type { SplitDraft } from '../runs/useSplit';
import { useChat } from '../screen/store';
import type { Earlier } from '../transcript/EarlierMessages';
import { Transcript } from '../transcript/Transcript';
import type { TranscriptSource } from '../transcript/transcript-rows';
import { transcriptTips } from '../transcript/transcript-tips';
import { Trouble } from '../trouble/Trouble';
import type { TroubleProps } from '../trouble/Trouble';
import { ChatHeader } from '../window/ChatHeader';
import { Hints } from '../window/Hints';
import type { ChatLayout } from '../window/layout';
import { SidePanel } from '../window/SidePanel';
import { useTodoEditor } from '../work/useTodoEditor';
import { Composing } from './Composing';
import { conversationHints } from './conversation-hints';
import type { HintOptions } from './conversation-hints';
import { conversationView, openedAgent } from './conversation-view';
import type { ConversationView } from './conversation-view';
import { Editing } from './Editing';
import { Overlays } from './Overlays';
import { useConversationKeys } from './useConversationKeys';
import { useDockLists } from './useDockLists';
import { useEarlierMessages } from './useEarlierMessages';
import { useRun } from './useRun';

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
    return <DiffView key={`${diff.scope} ${diff.path}`} chat={key} turn={turn} diff={diff} />;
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

type ConversationHintsProps = Omit<HintOptions, 'state' | 'tips'> & {
  source: TranscriptSource;
  lists: readonly DockList[];
  git: Git;
  width: number;
};

const ConversationHints = ({ source, lists, git, width, ...options }: ConversationHintsProps) => {
  const state = useChat((current) => current);
  const quote = useQuote();
  const { row, list } = dockPlace(lists, state.selected.dock);
  const dockTips = row?.tips ?? list?.tips ?? [];

  const tips = () => {
    if (state.pane === 'details') return tabMoves(git, state, state.selected.details);

    return state.pane === 'transcript' && !options.agent
      ? transcriptTips(source, state, quote)
      : dockTips;
  };

  return <Hints hints={conversationHints({ ...options, state, tips: tips() })} width={width} />;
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
  const commentEditor = useCommentEditor(ticket.key);

  if (!editing) return undefined;

  if (editing.what === 'comment') return commentEditor(editing.on);

  const { what, id } = editing;

  if (what === 'commit') return git.editor;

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

type OpenConversationProps = TroubleProps & { layout: ChatLayout; leave: () => void };

const useStop = ({ source, shell }: ConversationView, actions: ConversationActions) => {
  const run = useRun();

  if (source.running) return () => run(actions.stop);

  return shell && (() => run(() => actions.stopShell(shell.requestId)));
};

const OpenConversation = ({ connection, layout, leave, ...props }: OpenConversationProps) => {
  const hex = useHex();
  const { chats } = useApp();

  const { snapshot, earlier } = useEarlierMessages(props.snapshot);
  const { ticket, permission } = snapshot;
  const actions = conversationActions(chats, ticket.key);
  const view = conversationView(snapshot);
  const openAgent = useChat((state) => state.agent);
  const opened = openedAgent(view, openAgent);
  const { agent } = opened;
  const asking = !agent && Boolean(view.question ?? permission);
  const stop = useStop(view, actions);

  const split = useSplit(snapshot, actions);
  const council = useCouncil(snapshot, actions);
  const git = useGit(ticket, layout.details !== 'hidden');
  const width = layout.columnWidth;
  const lists = useDockLists({ snapshot, view, actions, split, council, width });
  const editor = useEditor({ ticket, actions, split, council, git });

  useConversationKeys({ ticket, opened, asking, actions, lists, editor, stop });
  useDockKeys(lists);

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
          {!agent && <Dock {...{ snapshot, lists, actions, layout }} />}
          {editor && <Editing editor={editor} layout={layout} />}
          {!editor && !agent?.council && (
            <Composing
              {...{ snapshot, view, agent, actions, layout, stop, leave }}
              ask={lists.find((list) => list.ask)?.ask}
            />
          )}
          <ConversationHints
            running={agent ? agent.status === 'running' : view.source.running}
            source={view.source}
            {...{ asking, agent, lists, git, editor, stop }}
            width={layout.columnWidth - 2}
          />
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
