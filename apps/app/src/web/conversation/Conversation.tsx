import type { PermissionRequest } from '@visor/shared/agents/agent-access';
import { openQuestion } from '@visor/shared/agents/ask-question';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { supportsRepository } from '@visor/shared/chats/ticket';
import type { PendingMessage } from '@visor/shared/chats/transcript';
import { conversationDirectory } from '@visor/shared/code/file-mentions';
import { voiceRoles } from '@visor/shared/speech/voice-roles';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { scrollDistance } from '@visor/ui/vim/scroll-distance';
import {
  ArrowDown,
  Clock3,
  MessageSquare,
  SendHorizontal,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Button } from 'react-aria-components';

import { ConnectedTab } from '~/web/browser/extension/ConnectedTab';
import { useDirectoryComments } from '~/web/code/comment-threads';
import { useEarlierMessages } from '~/web/conversation/useEarlierMessages';
import { CouncilCard } from '~/web/council/CouncilCard';
import { useDashboardPart } from '~/web/data/dashboard';
import { hasCheckout } from '~/web/git/checkout';
import { commitMarkdown } from '~/web/git/commit-markdown';
import { SplitCard } from '~/web/orchestration/SplitCard';
import { useAddRun } from '~/web/orchestration/useAddRun';
import { PiForkButton } from '~/web/pi-handoff/PiForkButton';
import { runHeaderProps } from '~/web/runs/header-pane';
import { StageActivity } from '~/web/runs/StageActivity';
import { RunStatusline } from '~/web/runs/statusline/RunStatusline';
import { useTicketAction, useWithdrawMessage } from '~/web/runs/ticket-actions';
import { MarkdownMore } from '~/web/shared/markdown/markdown-more';
import { ToolDirectory } from '~/web/shared/markdown/tool-directory';
import { useConversationVoice } from '~/web/speech/voice-preference';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { Composer } from './composer/Composer';
import { useComposerDraft } from './composer/useComposerDraft';
import { ConversationOutline } from './ConversationOutline';
import { ConversationProgress } from './ConversationProgress';
import { MessageSkeleton } from './ConversationSkeleton';
import { LiveReplyMessage } from './messages/LiveReplyMessage';
import { MessageItem } from './messages/MessageItem';
import { loadYaml } from './messages/skill-presentation';
import { ThinkingTrace } from './messages/ThinkingTrace';
import { useLiveReplies } from './messages/useLiveReplies';
import { conversationOutline, OUTLINE_ANCHOR } from './outline';
import { pendingText } from './pending-text';
import { PermissionPrompt } from './PermissionPrompt';
import { conversationMessages, withEmptyTurnNotice, withLiveShells } from './presentation';
import { QuestionPrompt } from './QuestionPrompt';
import { QuoteProvider } from './QuoteContext';
import { reviewFiles } from './review-threads/open-threads';
import { createScrollKeys, isJump, stepOffset } from './scroll-keys';
import type { ScrollAction } from './scroll-keys';
import { SuggestedReplies } from './SuggestedReplies';
import { TimelineItems } from './TimelineItems';
import { useConversationScroll } from './useConversationScroll';
import { EARLIER_PLACEHOLDER, useEarlierScroll } from './useEarlierScroll';
import type { Earlier } from './useEarlierScroll';
import { useHidingHeading } from './useHidingHeading';
import { useReadAloud } from './useReadAloud';
import { WorkingMessage } from './WorkingMessage';
import './assets/layout.css';
import './assets/messages.css';

type ConversationProps = {
  snapshot: ConversationSnapshot;
  focusControl?: ReactNode;
  controls?: ReactNode;
  navigation?: ReactNode;
  title?: ReactNode;
  onNewChat?: () => void;
};

type Activity = ReturnType<typeof conversationMessages>;

const scrollTimeline = (element: HTMLElement, action: Exclude<ScrollAction, 'bottom'>) => {
  if (isJump(action)) {
    const selector = action.endsWith('section') ? `:scope > [${OUTLINE_ANCHOR}]` : ':scope > *';

    const items = [
      ...(element.querySelector('[data-timeline-content]')?.querySelectorAll(selector) ?? []),
    ];

    const offset = stepOffset(element, items, action.startsWith('next'));

    if (offset !== undefined) {
      element.scrollBy({ top: offset });
    }

    return;
  }

  if (action === 'top') {
    element.scrollTo({ top: 0 });
  } else {
    element.scrollBy({ top: scrollDistance(action, element.clientHeight) });
  }
};

const useScrollKeys = (
  viewport: RefObject<HTMLDivElement | null>,
  scroll: (action: ScrollAction) => void,
) => {
  const [readScrollKey] = useState(createScrollKeys);

  const onScrollKey = (event: KeyboardEvent) => {
    const action = readScrollKey(event, viewport.current);

    if (!action) {
      return;
    }

    event.preventDefault();
    scroll(action);
  };

  return { onScrollKey, resetScrollKeys: readScrollKey.reset };
};

const BACK_ACTIONS: ReadonlySet<ScrollAction> = new Set([
  'scroll-half-up',
  'scroll-page-up',
  'scroll-line-up',
  'top',
  'previous-item',
  'previous-section',
]);

const useTimelineScroll = () => {
  const scrolling = useConversationScroll();
  const { viewport, jumpToLatest, stopFollowing } = scrolling;

  const scroll = (action: ScrollAction) => {
    const element = viewport.current;

    if (!element) {
      return;
    }

    if (action === 'bottom') {
      jumpToLatest();

      return;
    }

    if (BACK_ACTIONS.has(action) && element.scrollTop > 0) {
      stopFollowing();
    }

    scrollTimeline(element, action);
  };

  const keys = useScrollKeys(viewport, scroll);

  return { ...scrolling, ...keys, scroll };
};

export const Conversation = ({
  snapshot: latest,
  focusControl,
  controls,
  navigation,
  title,
  onNewChat,
}: ConversationProps) => {
  const { snapshot, ...older } = useEarlierMessages(latest);

  const settled =
    snapshot.ticket.status !== 'running' &&
    !snapshot.partial &&
    !snapshot.responseActivity &&
    !snapshot.ticket.failure;

  const activity = withEmptyTurnNotice(
    conversationMessages(withLiveShells(snapshot.messages, snapshot.shells)),
    settled,
  );

  const { viewport, ...timeline } = useTimelineScroll();
  const earlier = useEarlierScroll(viewport, snapshot.messages[0]?.id, older);
  const heading = useHidingHeading(viewport, useIsMobile());
  const titleId = useId();

  // A SKILL.md read can arrive any time, so YAML follows once the conversation has painted rather
  // than holding the conversation back when one does.
  useEffect(() => {
    void loadYaml().catch(() => {});
  }, []);

  return (
    <QuoteProvider key={snapshot.ticket.key}>
      <ToolDirectory value={conversationDirectory(snapshot.ticket)}>
        <MarkdownMore
          value={hasCheckout(snapshot.ticket) ? commitMarkdown(snapshot.ticket.key) : undefined}
        >
          <section
            className="conversation-panel"
            aria-labelledby={titleId}
            data-conversation-panel
            data-heading-hidden={heading.hidden || undefined}
          >
            <ConversationHeading
              titleId={titleId}
              snapshot={snapshot}
              focusControl={focusControl}
              controls={controls}
              navigation={navigation}
              title={title}
            />
            <TimelineRegion
              snapshot={snapshot}
              activity={activity}
              viewport={viewport}
              timeline={timeline}
              earlier={earlier}
              heading={heading}
            />
            <ConversationBottom
              snapshot={snapshot}
              activity={activity}
              atBottom={timeline.atBottom}
              onJumpToLatest={timeline.jumpToLatest}
              onScroll={timeline.scroll}
              onNewChat={onNewChat}
            />
          </section>
        </MarkdownMore>
      </ToolDirectory>
    </QuoteProvider>
  );
};

type TimelineRegionProps = {
  snapshot: ConversationSnapshot;
  activity: Activity;
  viewport: RefObject<HTMLDivElement | null>;
  timeline: Omit<ReturnType<typeof useTimelineScroll>, 'viewport'>;
  earlier: Earlier & { onScroll: () => void };
  heading: ReturnType<typeof useHidingHeading>;
};

const TimelineRegion = ({
  snapshot,
  activity,
  viewport,
  timeline,
  earlier,
  heading,
}: TimelineRegionProps) => {
  const anchorPrefix = useId();
  const outline = conversationOutline(activity, snapshot.ticket.stages);

  const jump = usePaneJump({ leader: 'leader.go-conversation', icon: MessageSquare });

  return (
    <div className="timeline-region" {...{ [VIM.pane]: true }} {...jump}>
      <div
        ref={viewport}
        className="timeline"
        data-at-bottom={timeline.atBottom || undefined}
        {...{ [VIM.scroll]: true }}
        role="region"
        tabIndex={0}
        aria-label="Conversation messages"
        onScroll={() => {
          timeline.onScroll();
          earlier.onScroll();
          heading.onScroll();
        }}
        onWheelCapture={(event) => {
          heading.onInput();
          timeline.onWheel(event);
        }}
        onTouchStartCapture={timeline.onTouchStart}
        onTouchMoveCapture={(event) => {
          heading.onInput();
          timeline.onTouchMove(event);
        }}
        onKeyDownCapture={(event) => {
          heading.onInput();
          timeline.onKeyDown(event);
        }}
        onKeyDown={(event) => timeline.onScrollKey(event.nativeEvent)}
        onBlur={timeline.resetScrollKeys}
      >
        <Timeline
          snapshot={snapshot}
          activity={activity}
          outline={outline}
          anchorPrefix={anchorPrefix}
          earlier={earlier}
        />
      </div>
      <ConversationOutline
        items={outline}
        anchorPrefix={anchorPrefix}
        active={timeline.active}
        onNavigate={timeline.jumpToAnchor}
        earlier={
          earlier.more
            ? {
                loading: earlier.loading,
                show: () => {
                  timeline.stopFollowing();
                  timeline.scroll('top');
                  earlier.show();
                },
              }
            : undefined
        }
      />
    </div>
  );
};

type ConversationHeadingProps = Pick<
  ConversationProps,
  'snapshot' | 'focusControl' | 'controls' | 'navigation' | 'title'
> & { titleId: string };

const ConversationHeading = ({
  titleId,
  snapshot,
  focusControl,
  controls,
  navigation,
  title,
}: ConversationHeadingProps) => {
  const jump = usePaneJump({ leader: 'leader.go-conversation-toolbar', icon: SlidersHorizontal });

  return (
    <div className="panel-heading" {...runHeaderProps} {...jump} data-panel-heading>
      <div className="conversation-heading-title">
        {navigation ?? (!title && <MessageSquare size={18} />)}
        <h2 id={titleId}>{title ?? 'Conversation'}</h2>
        {!title && (
          <span className="subtle-count" title="Messages in the current snapshot">
            {snapshot.messages.length}
          </span>
        )}
        <ConnectedTab conversationKey={snapshot.ticket.key} />
      </div>
      {controls ?? (
        <div className="pi-fork-header-actions">
          {focusControl}
          {supportsRepository(snapshot.ticket) && <PiForkButton ticketKey={snapshot.ticket.key} />}
        </div>
      )}
    </div>
  );
};

// A long conversation only loads its latest messages, so ids rather than length say which are new.
const useNewMessages = (activity: Activity) => {
  const [opened] = useState(() => ({
    ids: new Set(activity.map((message) => message.id)),
    first: activity[0]?.id,
  }));

  const start = activity.findIndex((message) => message.id === opened.first);

  return (message: Activity[number], index: number) =>
    message.role === 'user' && index > start && !opened.ids.has(message.id);
};

const EARLIER_ROWS = [
  { role: 'assistant', lines: 2 },
  { role: 'user', lines: 1 },
  { role: 'assistant', lines: 3 },
] as const;

const EarlierMessages = ({ earlier }: { earlier: Earlier }) => {
  if (earlier.error) {
    return (
      <div className="earlier-failed">
        <ErrorNotice>{errorText(earlier.error)}</ErrorNotice>
        <Button className="button button-quiet" onPress={earlier.show}>
          Try again
        </Button>
      </div>
    );
  }

  if (!earlier.more) {
    return null;
  }

  return (
    <div
      className="earlier-placeholder"
      {...{ [EARLIER_PLACEHOLDER]: true }}
      {...(earlier.loading
        ? { role: 'status', 'aria-label': 'Loading earlier messages', 'aria-busy': true }
        : { 'aria-hidden': true })}
    >
      {EARLIER_ROWS.map((row, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Static skeleton rows.
        <MessageSkeleton key={index} {...row} index={EARLIER_ROWS.length - 1 - index} />
      ))}
    </div>
  );
};

const ConversationWelcome = () => (
  <div className="conversation-welcome">
    <span className="agent-avatar">
      <MascotMark />
    </span>
    <h3>No messages</h3>
    <p>Send a message to begin.</p>
  </div>
);

type TimelineProps = {
  snapshot: ConversationSnapshot;
  activity: Activity;
  outline: ReturnType<typeof conversationOutline>;
  anchorPrefix: string;
  earlier: Earlier;
};

const Timeline = ({ snapshot, activity, outline, anchorPrefix, earlier }: TimelineProps) => {
  const { messages, partial, tools } = snapshot;
  const voiceOn = useConversationVoice(snapshot.ticket)?.on;
  const isNew = useNewMessages(activity);
  const replies = useLiveReplies(activity, partial);

  const settled = snapshot.ticket.status !== 'running' && !partial;
  const voice = voiceOn ? voiceRoles(activity, settled) : undefined;
  const reply = useReadAloud(activity, settled);
  const speaking = voiceOn ? reply : undefined;

  const running = snapshot.ticket.status === 'running';
  const anchors = new Set(outline.map((item) => item.index));
  const sides = useDashboardPart(({ appearance }) => appearance?.messageSides).data;

  return (
    <div
      className="timeline-content"
      data-timeline-content
      data-message-sides={sides ? '' : undefined}
    >
      <EarlierMessages earlier={earlier} />
      {messages.length === 0 && !partial && <ConversationWelcome />}
      <TimelineItems
        messages={activity}
        tools={tools}
        running={running}
        streaming={Boolean(partial)}
        stages={snapshot.ticket.stages}
        keyOf={(message) => replies.stored.get(message.id)?.key ?? message.id}
        renderMessage={(item) => (
          <div
            id={`${anchorPrefix}-${item.index}`}
            {...{ [OUTLINE_ANCHOR]: anchors.has(item.index) ? '' : undefined }}
            data-new={isNew(item.message, item.index) ? '' : undefined}
          >
            <LiveReplyMessage text={item.message.text} live={replies.stored.get(item.message.id)}>
              <MessageItem
                ticketKey={snapshot.ticket.key}
                stages={snapshot.ticket.stages}
                message={item.message}
                voice={item.message.id === speaking ? 'speak' : voice?.get(item.message.id)}
                liveTool={item.liveTool}
              />
            </LiveReplyMessage>
          </div>
        )}
        trailing={[
          ...(snapshot.partialThinking
            ? [
                {
                  key: 'thinking',
                  node: <ThinkingTrace text={snapshot.partialThinking} streaming />,
                },
              ]
            : []),
          ...(replies.partial
            ? [
                {
                  key: replies.partial.key,
                  // The same elements as the message it becomes, so the reveal carries on through it.
                  node: (
                    <div>
                      <LiveReplyMessage
                        text={partial}
                        live={replies.partial}
                        ended={snapshot.partialEnded}
                      />
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {snapshot.responseActivity && !partial && tools.length === 0 && (
        <WorkingMessage activity={snapshot.responseActivity} />
      )}
    </div>
  );
};

type PendingMessagesProps = {
  pending: PendingMessage[];
  agents: StageAgentProgress[];
  action: ReturnType<typeof useTicketAction>;
  withdraw: ReturnType<typeof useWithdrawMessage>;
};

const PendingMessages = ({ pending, agents, action, withdraw }: PendingMessagesProps) => {
  const busy = action.isPending || withdraw.isPending;
  const subagent = agents.find((agent) => agent.status === 'running' && !agent.background);
  const name = subagent && (subagent.agentName ?? `the ${subagent.role}`);

  return (
    <section className="pending-messages" aria-label="Messages waiting for Visor">
      <div className="pending-header">
        <p className="pending-caption">
          <Clock3 size={15} />
          {name ? `Waiting for ${name} to report` : 'Goes in after the current step'}
        </p>
        {pending.length > 1 && (
          <Button
            className="button button-primary"
            isDisabled={busy}
            aria-description="Interrupt the current response and send these messages together"
            onPress={() =>
              action.mutate({ action: 'send-all-now', ids: pending.map((message) => message.id) })
            }
          >
            <SendHorizontal size={15} className="send-now-icon" aria-hidden="true" />
            Send all now ({pending.length})
          </Button>
        )}
      </div>
      <ul>
        {pending.map((message) => (
          <li key={message.id} className="pending-message">
            <span className="pending-message-text">{pendingText(message)}</span>
            {message.mode === 'followUp' && (
              <span className="pending-message-when">After this turn</span>
            )}
            <Button
              className="button button-quiet pending-cancel"
              aria-label={`Send now: ${pendingText(message).slice(0, 60)}`}
              aria-description="Interrupt the current response and send this message"
              isDisabled={busy}
              onPress={() => action.mutate({ action: 'send-now', id: message.id })}
            >
              <SendHorizontal size={15} className="send-now-icon" aria-hidden="true" />
              Send now
            </Button>
            <Button
              className="button button-quiet pending-cancel"
              aria-label={`Cancel: ${pendingText(message).slice(0, 60)}`}
              aria-description="Return this message to the composer for editing"
              isDisabled={busy}
              onPress={() => withdraw.mutate(message.id)}
            >
              <X size={15} aria-hidden="true" />
              Cancel
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
};

const AgentPrompt = ({
  ticketKey,
  question,
  permission,
  children,
  onSent,
}: {
  ticketKey: string;
  question: ReturnType<typeof openQuestion>;
  permission: PermissionRequest | undefined;
  children: ReactNode;
  onSent: () => void;
}) =>
  question ? (
    <QuestionPrompt key={question.id} ticketKey={ticketKey} question={question} onSent={onSent}>
      {children}
    </QuestionPrompt>
  ) : (
    permission !== undefined && (
      <PermissionPrompt key={permission.id} ticketKey={ticketKey} permission={permission}>
        {children}
      </PermissionPrompt>
    )
  );

type ConversationBottomProps = {
  snapshot: ConversationSnapshot;
  activity: Activity;
  atBottom: boolean;
  onJumpToLatest: () => void;
  onScroll: (action: ScrollAction) => void;
  onNewChat?: () => void;
};

const ConversationBottom = ({
  snapshot,
  activity,
  atBottom,
  onJumpToLatest,
  onScroll,
  onNewChat,
}: ConversationBottomProps) => {
  const { ticket, pending, permission } = snapshot;
  const question = openQuestion(activity);
  const asking = Boolean(question ?? permission);
  const statusline = <RunStatusline ticket={ticket} agent={snapshot.agent} />;
  // Hoisted above PendingMessages so send-now and cancel still toast failures if the list unmounts mid-race.
  const pendingAction = useTicketAction(ticket.key, { toastFailures: true });
  const draft = useComposerDraft(ticket, onJumpToLatest);
  const withdraw = useWithdrawMessage(ticket.key, draft.restore);
  const directory = conversationDirectory(ticket);
  const review = reviewFiles(ticket.key, useDirectoryComments(directory));
  const addRun = useAddRun(draft.content, draft.changeContent);
  const { split, council } = snapshot;

  return (
    <div className="conversation-bottom" data-run-shape="bottom">
      <StageActivity ticket={ticket} />
      {pending.length > 0 && (
        <PendingMessages
          pending={pending}
          agents={snapshot.agents ?? []}
          action={pendingAction}
          withdraw={withdraw}
        />
      )}
      {!atBottom && (
        <div className="conversation-navigation">
          <Button className="latest-button" onPress={onJumpToLatest}>
            <ArrowDown size={16} />
            Jump to latest
          </Button>
        </div>
      )}
      <ConversationProgress
        ticketKey={ticket.key}
        stages={ticket.stages}
        todos={snapshot.todos ?? []}
        agents={snapshot.agents ?? []}
        review={directory ? { folder: directory, files: review } : undefined}
        runs={split && { orchestrator: ticket, ...split, onAddRun: addRun }}
        council={council?.runs.at(-1)}
      />
      {split && <SplitCard orchestrator={ticket} split={split} />}
      {council?.proposal && <CouncilCard ticketKey={ticket.key} proposal={council.proposal} />}
      <SuggestedReplies
        activity={activity}
        status={ticket.status}
        asking={Boolean(question)}
        draft={draft}
      />
      <AgentPrompt
        ticketKey={ticket.key}
        question={question}
        permission={permission}
        onSent={onJumpToLatest}
      >
        {statusline}
      </AgentPrompt>
      {/* Hidden rather than unmounted while Visor asks, so the draft and its attachments stay. */}
      <div hidden={asking}>
        <Composer
          ticket={ticket}
          agent={snapshot.agent}
          runningShell={activity.findLast((message) => message.shell?.status === 'running')?.shell}
          draft={draft}
          onScroll={onScroll}
          onNewChat={onNewChat}
        >
          {!asking && statusline}
        </Composer>
      </div>
    </div>
  );
};
