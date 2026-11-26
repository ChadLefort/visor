import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  TerminalChatInterrupt,
  TerminalChatSession,
  TerminalChatSnapshot,
} from '@visor/shared/terminal-chat';
import { errorText } from '@visor/ui/api';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { Button, TextArea } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronDown, Square } from 'lucide-react';
import {
  type FC,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Form, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

import { MessageItem } from '@/web/conversation/messages/MessageItem';
import { TimelineItems } from '@/web/conversation/TimelineItems';
import { WorkingMessage } from '@/web/conversation/WorkingMessage';

import { type ActiveTerminalChatHarness, sendTerminalInterrupt, sendTerminalPrompt } from './api';
import { terminalChatStatusKey, useTerminalChatStream } from './useTerminalChat';

const INITIAL_LIMIT = 60;
const LIMIT_STEP = 60;
const MAX_LIMIT = 200;
const BOTTOM_SLACK_PX = 24;

const sessionLabel = (session: TerminalChatSession) =>
  session.title?.trim() || session.id.slice(0, 12);

const useChatScroll = (revision: number) => {
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const element = viewport.current;

    if (!element || !following.current) return;

    element.scrollTop = element.scrollHeight;
  }, [revision]);

  const onScroll = () => {
    const element = viewport.current;

    if (!element) return;

    const nearBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight <= BOTTOM_SLACK_PX;

    following.current = nearBottom;
    setAtBottom(nearBottom);
  };

  const jumpToBottom = () => {
    const element = viewport.current;

    following.current = true;
    setAtBottom(true);

    if (element) element.scrollTop = element.scrollHeight;
  };

  return { viewport, atBottom, onScroll, jumpToBottom };
};

type SessionSwitcherProps = {
  candidates: readonly TerminalChatSession[];
  selectedId: string | null;
  onSelect: (sessionId: string) => void;
};

const SessionSwitcher: FC<SessionSwitcherProps> = ({ candidates, selectedId, onSelect }) => (
  <Select
    className="terminal-chat-session"
    aria-label="Session"
    selectedKey={selectedId ?? candidates[0]?.id}
    onSelectionChange={(key) => {
      if (typeof key === 'string') onSelect(key);
    }}
  >
    <Button className="select-trigger terminal-chat-session-trigger">
      <SelectValue />
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox>
        {candidates.map((session) => {
          const label = sessionLabel(session);

          return (
            <ListBoxItem key={session.id} id={session.id} textValue={label}>
              {({ isSelected }) => (
                <>
                  <span className="option-label">{label}</span>
                  {isSelected && <Check size={14} aria-hidden="true" />}
                </>
              )}
            </ListBoxItem>
          );
        })}
      </ListBox>
    </Popover>
  </Select>
);

type ChatHeaderProps = {
  mark: string;
  name: string;
  model?: string;
  candidates: readonly TerminalChatSession[];
  sessionId: string | null;
  hasEarlier: boolean;
  onSelectSession: (sessionId: string) => void;
  onLoadEarlier: () => void;
};

const ChatHeader: FC<ChatHeaderProps> = ({
  mark,
  name,
  model,
  candidates,
  sessionId,
  hasEarlier,
  onSelectSession,
  onLoadEarlier,
}) => (
  <div className="terminal-chat-header">
    <div className="terminal-chat-identity">
      <ProviderIcon provider={mark} size={16} />
      <span className="terminal-chat-name">{name}</span>
      {model && <span className="badge terminal-chat-model">{model}</span>}
    </div>
    <div className="terminal-chat-actions">
      {candidates.length > 1 && (
        <SessionSwitcher
          candidates={candidates}
          selectedId={sessionId}
          onSelect={onSelectSession}
        />
      )}
      {hasEarlier && (
        <Button className="button button-quiet terminal-chat-earlier" onPress={onLoadEarlier}>
          Load earlier
        </Button>
      )}
    </div>
  </div>
);

type BlockedBannerProps = { onSwitchToTerminal: () => void };

const BlockedBanner: FC<BlockedBannerProps> = ({ onSwitchToTerminal }) => (
  <div className="terminal-chat-blocked" role="status">
    <AlertTriangle size={15} aria-hidden="true" />
    <span>Waiting for input in terminal</span>
    <Button className="button button-quiet" onPress={onSwitchToTerminal}>
      Switch to terminal
    </Button>
  </div>
);

type ChatEmptyStateProps = {
  mark: string;
  name: string;
  state?: TerminalChatSnapshot['state'];
  error?: string;
  onSwitchToTerminal: () => void;
};

const ChatEmptyState: FC<ChatEmptyStateProps> = ({
  mark,
  name,
  state,
  error,
  onSwitchToTerminal,
}) => {
  if (error) {
    return (
      <div className="terminal-chat-empty">
        <ErrorNotice>{error}</ErrorNotice>
      </div>
    );
  }

  if (state === 'unsupported') {
    return (
      <div className="terminal-chat-empty">
        <p>This terminal is not running a supported chat harness.</p>
        <Button className="button button-quiet" onPress={onSwitchToTerminal}>
          Switch to terminal
        </Button>
      </div>
    );
  }

  return (
    <div className="terminal-chat-empty" role="status">
      <ProviderIcon provider={mark} size={24} />
      <p>
        {!state || state === 'waiting' ? `Waiting for ${name}...` : `Send a message to ${name}.`}
      </p>
    </div>
  );
};

type ChatTranscriptProps = {
  terminalId: string;
  mark: string;
  name: string;
  snapshot?: TerminalChatSnapshot;
  error?: string;
  working: boolean;
  viewport: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  onScroll: () => void;
  onJumpToBottom: () => void;
  onSwitchToTerminal: () => void;
};

const ChatTranscript: FC<ChatTranscriptProps> = ({
  terminalId,
  mark,
  name,
  snapshot,
  error,
  working,
  viewport,
  atBottom,
  onScroll,
  onJumpToBottom,
  onSwitchToTerminal,
}) => {
  const hasContent =
    Boolean(snapshot) &&
    snapshot?.state !== 'waiting' &&
    snapshot?.state !== 'unsupported' &&
    ((snapshot?.messages.length ?? 0) > 0 || (snapshot?.tools.length ?? 0) > 0 || working);

  return (
    <div className="terminal-chat-scroll-wrap">
      <div
        ref={viewport}
        className="terminal-chat-messages"
        role="region"
        aria-label={`${name} chat messages`}
        onScroll={onScroll}
      >
        {hasContent && snapshot ? (
          <div className="timeline-content">
            <TimelineItems
              messages={snapshot.messages}
              tools={snapshot.tools}
              running={working}
              streaming={false}
              renderMessage={(item) => (
                <MessageItem
                  message={item.message}
                  liveTool={item.liveTool}
                  assistant={{ name, avatar: <ProviderIcon provider={mark} size={18} /> }}
                />
              )}
            />
            {working && (
              <WorkingMessage
                activity={{ id: `terminal-chat-${snapshot.sessionId ?? terminalId}` }}
                assistant={{ name, avatar: <ProviderIcon provider={mark} size={18} /> }}
              />
            )}
          </div>
        ) : (
          <ChatEmptyState
            mark={mark}
            name={name}
            state={snapshot?.state}
            error={error}
            onSwitchToTerminal={onSwitchToTerminal}
          />
        )}
      </div>
      {!atBottom && hasContent && (
        <div className="terminal-chat-jump">
          <Button
            className="button button-quiet terminal-chat-jump-button"
            onPress={onJumpToBottom}
          >
            <ArrowDown size={15} aria-hidden="true" />
            Jump to latest
          </Button>
        </div>
      )}
    </div>
  );
};

const useChatComposer = (
  terminalId: string,
  interrupt: TerminalChatInterrupt,
  onSent: () => void,
) => {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');

  const refreshStatus = () =>
    void queryClient.invalidateQueries({ queryKey: terminalChatStatusKey(terminalId) });

  const send = useMutation({
    retry: false,
    mutationFn: (text: string) => sendTerminalPrompt(terminalId, text),
    onSuccess: onSent,
    onError: (_error, sent) => {
      setDraft((current) => (current ? current : sent));
    },
    onSettled: refreshStatus,
  });

  const stop = useMutation({
    retry: false,
    mutationFn: () => sendTerminalInterrupt(terminalId, interrupt),
    onSettled: refreshStatus,
  });

  const submitPrompt = () => {
    const text = draft.trim();

    if (!text || send.isPending) return;

    setDraft('');
    send.mutate(text);
  };

  return { draft, setDraft, send, stop, submitPrompt };
};

type ChatComposerProps = {
  terminalId: string;
  name: string;
  interrupt: TerminalChatInterrupt;
  working: boolean;
  onSent: () => void;
};

const ChatComposer: FC<ChatComposerProps> = ({ terminalId, name, interrupt, working, onSent }) => {
  const { draft, setDraft, send, stop, submitPrompt } = useChatComposer(
    terminalId,
    interrupt,
    onSent,
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitPrompt();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitPrompt();
    }
  };

  const failure = send.error ?? stop.error;

  return (
    <div className="terminal-chat-composer-wrap">
      {failure && <ErrorNotice>{errorText(failure)}</ErrorNotice>}
      <Form className="terminal-chat-composer" onSubmit={onSubmit}>
        <TextArea
          className="terminal-chat-input"
          aria-label={`Message ${name}`}
          placeholder={`Message ${name}...`}
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="terminal-chat-composer-actions">
          {working && (
            <Button
              className="button button-quiet terminal-chat-stop"
              aria-label="Stop"
              isDisabled={stop.isPending}
              onPress={() => stop.mutate()}
            >
              <Square size={14} aria-hidden="true" />
              Stop
            </Button>
          )}
          <Button
            type="submit"
            className="button button-primary terminal-chat-send"
            aria-label="Send message"
            isDisabled={!draft.trim() || send.isPending}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </Button>
        </div>
      </Form>
    </div>
  );
};

type TerminalChatViewProps = {
  terminalId: string;
  harness: ActiveTerminalChatHarness;
  onSwitchToTerminal: () => void;
};

export const TerminalChatView: FC<TerminalChatViewProps> = ({
  terminalId,
  harness,
  onSwitchToTerminal,
}) => {
  const [selectedSession, setSelectedSession] = useState<string>();
  const [limit, setLimit] = useState<number>();

  const { snapshot, error } = useTerminalChatStream(terminalId, true, selectedSession, limit);

  const mark = snapshot?.mark || harness.mark;
  const name = snapshot?.name || harness.name;
  const interrupt = snapshot?.interrupt ?? harness.interrupt;
  const working = snapshot?.status === 'working';
  const { viewport, atBottom, onScroll, jumpToBottom } = useChatScroll(snapshot?.revision ?? 0);

  return (
    <div className="terminal-chat" data-terminal-chat>
      <ChatHeader
        mark={mark}
        name={name}
        model={snapshot?.model}
        candidates={snapshot?.candidates ?? []}
        sessionId={selectedSession ?? snapshot?.sessionId ?? null}
        hasEarlier={Boolean(snapshot?.hasEarlier)}
        onSelectSession={(nextId) => {
          setSelectedSession(nextId);
          setLimit(undefined);
        }}
        onLoadEarlier={() =>
          setLimit((current) => Math.min((current ?? INITIAL_LIMIT) + LIMIT_STEP, MAX_LIMIT))
        }
      />
      {snapshot?.status === 'blocked' && <BlockedBanner onSwitchToTerminal={onSwitchToTerminal} />}
      <ChatTranscript
        terminalId={terminalId}
        mark={mark}
        name={name}
        snapshot={snapshot}
        error={error}
        working={working}
        viewport={viewport}
        atBottom={atBottom}
        onScroll={onScroll}
        onJumpToBottom={jumpToBottom}
        onSwitchToTerminal={onSwitchToTerminal}
      />
      <ChatComposer
        terminalId={terminalId}
        name={name}
        interrupt={interrupt}
        working={working}
        onSent={jumpToBottom}
      />
    </div>
  );
};
