import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  TerminalChatContext,
  TerminalChatInterrupt,
  TerminalChatModel,
  TerminalChatSnapshot,
} from '@visor/shared/terminal-chat';
import type { ModelOption } from '@visor/shared/types';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { AlertTriangle, ArrowDown, Gauge } from 'lucide-react';
import { type FC, type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';

import { ComposerForm } from '@/web/conversation/composer/ComposerForm';
import { MessageItem } from '@/web/conversation/messages/MessageItem';
import { TimelineItems } from '@/web/conversation/TimelineItems';
import { WorkingMessage } from '@/web/conversation/WorkingMessage';
import { ModelPicker } from '@/web/runs/model/ModelPicker';
import { AccountLimits } from '@/web/runs/statusline/AccountLimits';
import { contextColor, contextPercent } from '@/web/runs/statusline/color';
import { contextText } from '@/web/runs/statusline/format';
import { ContextDetails, StatusDetails } from '@/web/runs/statusline/StatusDetails';
import '@/web/conversation/assets/outline.css';
import '@/web/runs/assets/statusline.css';

import {
  type ActiveTerminalChatHarness,
  sendTerminalInterrupt,
  sendTerminalModelSwitch,
  sendTerminalOpenResume,
  sendTerminalPrompt,
  sendTerminalRawInput,
  sendTerminalResumeSession,
} from './api';
import { TerminalChatQuestionPrompt } from './TerminalChatQuestionPrompt';
import { TerminalSessionPicker } from './TerminalSessionPicker';
import { terminalChatStatusKey, useTerminalChatStream } from './useTerminalChat';

const INITIAL_LIMIT = 60;
const LIMIT_STEP = 60;
const MAX_LIMIT = 1000;
const BOTTOM_SLACK_PX = 24;
const TOP_LOAD_THRESHOLD_PX = 160;

const toModelOption = (mark: string, entry: TerminalChatModel): ModelOption => {
  const slash = entry.id.indexOf('/');
  const provider = slash > 0 ? entry.id.slice(0, slash) : mark;
  const id = slash > 0 ? entry.id.slice(slash + 1) : entry.id;

  return {
    provider,
    id,
    name: entry.label || id,
    contextWindow: null,
    thinkingLevels: ['off'],
  };
};

const terminalModelPickerData = (
  mark: string,
  availableModels: readonly TerminalChatModel[],
  activeModel?: string,
) => {
  const rawByKey = new Map<string, string>();
  const models: ModelOption[] = [];

  const pushEntry = (entry: TerminalChatModel) => {
    const option = toModelOption(mark, entry);
    const key = `${option.provider}\0${option.id}`;

    if (rawByKey.has(key)) return option;

    rawByKey.set(key, entry.id);
    models.push(option);

    return option;
  };

  let selected: ModelOption | undefined;

  for (const entry of availableModels) {
    const option = pushEntry(entry);

    if (
      activeModel &&
      (entry.id === activeModel || entry.label === activeModel || option.id === activeModel)
    ) {
      selected = option;
    }
  }

  if (activeModel && !selected) selected = pushEntry({ id: activeModel, label: activeModel });

  return {
    models,
    selected,
    resolveId: (option: ModelOption) =>
      rawByKey.get(`${option.provider}\0${option.id}`) ??
      (option.provider === mark ? option.id : `${option.provider}/${option.id}`),
  };
};

type ChatScrollOptions = {
  revision: number;
  canLoadEarlier: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
};

const useChatScroll = ({
  revision,
  canLoadEarlier,
  loadingEarlier,
  onLoadEarlier,
}: ChatScrollOptions) => {
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const prependAnchor = useRef<{ top: number; height: number } | null>(null);
  const [atBottom, setAtBottom] = useState(true);

  useEffect(() => {
    const element = viewport.current;

    if (!element) return;

    if (prependAnchor.current) {
      const anchor = prependAnchor.current;

      prependAnchor.current = null;
      element.scrollTop = anchor.top + (element.scrollHeight - anchor.height);

      return;
    }

    if (following.current) element.scrollTop = element.scrollHeight;
  }, [revision]);

  const onScroll = () => {
    const element = viewport.current;

    if (!element) return;

    const nearBottom =
      element.scrollHeight - element.scrollTop - element.clientHeight <= BOTTOM_SLACK_PX;

    following.current = nearBottom;
    setAtBottom(nearBottom);

    if (
      canLoadEarlier &&
      !loadingEarlier &&
      !nearBottom &&
      element.scrollHeight > element.clientHeight + 40 &&
      element.scrollTop <= TOP_LOAD_THRESHOLD_PX
    ) {
      prependAnchor.current = { top: element.scrollTop, height: element.scrollHeight };
      onLoadEarlier();
    }
  };

  const jumpToBottom = () => {
    const element = viewport.current;

    prependAnchor.current = null;
    following.current = true;
    setAtBottom(true);

    if (element) element.scrollTop = element.scrollHeight;
  };

  return { viewport, atBottom, onScroll, jumpToBottom };
};

type ContextMeterProps = { context: TerminalChatContext };

const ContextMeter: FC<ContextMeterProps> = ({ context }) => {
  const label = contextText(context);
  const percent = contextPercent(context);

  return (
    <StatusDetails
      className="runtime-context"
      label={`Context: ${label} used`}
      icon={<Gauge size={17} />}
      text={label}
      color={contextColor(percent)}
    >
      <ContextDetails context={context} />
    </StatusDetails>
  );
};

type ChatStatuslineProps = {
  mark: string;
  name: string;
  snapshot?: TerminalChatSnapshot;
  modelSwitching: boolean;
  sessionId: string | null;
  onSelectModel: (modelId: string) => void;
  onOpenTerminalModel: () => void;
  onSelectSession: (sessionId: string) => void;
  onOpenTerminalResume: () => void;
};

const ChatStatusline: FC<ChatStatuslineProps> = ({
  mark,
  name,
  snapshot,
  modelSwitching,
  sessionId,
  onSelectModel,
  onOpenTerminalModel,
  onSelectSession,
  onOpenTerminalResume,
}) => {
  const candidates = snapshot?.candidates ?? [];
  const picker = terminalModelPickerData(mark, snapshot?.availableModels ?? [], snapshot?.model);

  return (
    <div className="runtime-statusline-container">
      <div className="runtime-statusline" aria-label={`${name} session controls`}>
        <div className="runtime-group runtime-group-model">
          <ModelPicker
            models={picker.models}
            selected={picker.selected}
            placeholder={name}
            offer={false}
            isDisabled={modelSwitching}
            footerAction={{ label: 'Open /model in terminal', onPress: onOpenTerminalModel }}
            onChange={(model) => {
              const nextId = picker.resolveId(model);

              if (nextId !== snapshot?.model) onSelectModel(nextId);
            }}
          />
          {snapshot?.context && <ContextMeter context={snapshot.context} />}
          {snapshot?.providerUsage && <AccountLimits usage={snapshot.providerUsage} />}
          {candidates.length > 0 && (
            <TerminalSessionPicker
              candidates={candidates}
              selectedId={sessionId}
              onSelect={onSelectSession}
              onOpenTerminalResume={onOpenTerminalResume}
            />
          )}
        </div>
      </div>
    </div>
  );
};

type BlockedBannerProps = {
  toolName?: string;
  cancelling: boolean;
  onCancel: () => void;
  onSwitchToTerminal: () => void;
};

const BlockedBanner: FC<BlockedBannerProps> = ({
  toolName,
  cancelling,
  onCancel,
  onSwitchToTerminal,
}) => (
  <div className="terminal-chat-blocked" role="status">
    <AlertTriangle size={15} aria-hidden="true" />
    <span>
      {toolName ? `${toolName} needs input in terminal` : 'Waiting for input in terminal'}
    </span>
    <div className="terminal-chat-actions">
      <Button className="button button-quiet" isDisabled={cancelling} onPress={onCancel}>
        Cancel
      </Button>
      <Button className="button button-quiet" onPress={onSwitchToTerminal}>
        Switch to terminal
      </Button>
    </div>
  </div>
);

type ChatEmptyStateProps = {
  mark: string;
  name: string;
  state?: TerminalChatSnapshot['state'];
  hasCandidates: boolean;
  error?: string;
  onSwitchToTerminal: () => void;
};

const ChatEmptyState: FC<ChatEmptyStateProps> = ({
  mark,
  name,
  state,
  hasCandidates,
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

  const message =
    state === 'waiting'
      ? hasCandidates
        ? `New ${name} session — send a message below, or pick an existing session.`
        : `New ${name} session — send a message below to start.`
      : !state
        ? `Waiting for ${name}...`
        : `Send a message to ${name}.`;

  return (
    <div className="terminal-chat-empty" role="status">
      <ProviderIcon provider={mark} size={24} />
      <p>{message}</p>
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
  loadingEarlier: boolean;
  viewport: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onSwitchToTerminal: () => void;
};

const hasTranscriptContent = (snapshot: TerminalChatSnapshot | undefined, working: boolean) => {
  if (!snapshot || snapshot.state === 'waiting' || snapshot.state === 'unsupported') return false;

  return snapshot.messages.length > 0 || snapshot.tools.length > 0 || working;
};

const ChatTranscript: FC<ChatTranscriptProps> = ({
  terminalId,
  mark,
  name,
  snapshot,
  error,
  working,
  loadingEarlier,
  viewport,
  onScroll,
  onSwitchToTerminal,
}) => {
  const showTranscript = hasTranscriptContent(snapshot, working);

  return (
    <div className="terminal-chat-scroll-wrap">
      <div
        ref={viewport}
        className="terminal-chat-messages"
        role="region"
        aria-label={`${name} chat messages`}
        onScroll={onScroll}
      >
        {showTranscript && snapshot ? (
          <div className="timeline-content">
            {loadingEarlier && (
              <div className="terminal-chat-loading-earlier" role="status">
                Loading earlier…
              </div>
            )}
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
            hasCandidates={Boolean(snapshot?.candidates.length)}
            error={error}
            onSwitchToTerminal={onSwitchToTerminal}
          />
        )}
      </div>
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

  const sendVoice = (spoken: string) => {
    const text = spoken.trim();

    if (!text || send.isPending) return;

    send.mutate(text);
  };

  return { draft, setDraft, send, stop, submitPrompt, sendVoice };
};

type ChatFooterProps = {
  terminalId: string;
  mark: string;
  name: string;
  interrupt: TerminalChatInterrupt;
  working: boolean;
  snapshot?: TerminalChatSnapshot;
  showJumpToLatest: boolean;
  onJumpToLatest: () => void;
  modelSwitching: boolean;
  sessionId: string | null;
  onSelectModel: (modelId: string) => void;
  onOpenTerminalModel: () => void;
  onSelectSession: (sessionId: string) => void;
  onOpenTerminalResume: () => void;
  onSent: () => void;
};

const ChatFooter: FC<ChatFooterProps> = ({
  terminalId,
  mark,
  name,
  interrupt,
  working,
  snapshot,
  showJumpToLatest,
  onJumpToLatest,
  modelSwitching,
  sessionId,
  onSelectModel,
  onOpenTerminalModel,
  onSelectSession,
  onOpenTerminalResume,
  onSent,
}) => {
  const { draft, setDraft, send, stop, submitPrompt, sendVoice } = useChatComposer(
    terminalId,
    interrupt,
    onSent,
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitPrompt();
  };

  const question = snapshot?.question;

  return (
    <div className="terminal-chat-composer-wrap">
      {showJumpToLatest && !question && (
        <div className="conversation-navigation">
          <Button className="latest-button" onPress={onJumpToLatest}>
            <ArrowDown size={16} />
            Jump to latest
          </Button>
        </div>
      )}
      {question && (
        <TerminalChatQuestionPrompt
          key={question.id}
          terminalId={terminalId}
          question={question}
          onSent={onSent}
        />
      )}
      <div hidden={Boolean(question)}>
        <ComposerForm
          content={draft}
          onChange={setDraft}
          onSubmit={onSubmit}
          authenticated
          pending={send.isPending}
          sendDisabled={!draft.trim() || send.isPending}
          error={send.error ?? stop.error}
          label={`Message ${name}`}
          placeholder={`Message ${name}...`}
          onVoice={sendVoice}
          working={
            working
              ? { onStop: () => stop.mutate(), stopLabel: 'Stop', isStopping: stop.isPending }
              : undefined
          }
        >
          <ChatStatusline
            mark={mark}
            name={name}
            snapshot={snapshot}
            modelSwitching={modelSwitching}
            sessionId={sessionId}
            onSelectModel={onSelectModel}
            onOpenTerminalModel={onOpenTerminalModel}
            onSelectSession={onSelectSession}
            onOpenTerminalResume={onOpenTerminalResume}
          />
        </ComposerForm>
      </div>
    </div>
  );
};

const useTerminalChatActions = (terminalId: string, onSwitchToTerminal: () => void) => {
  const queryClient = useQueryClient();

  const refreshStatus = () =>
    void queryClient.invalidateQueries({ queryKey: terminalChatStatusKey(terminalId) });

  const switchModel = useMutation({
    retry: false,
    mutationFn: (modelId: string) => sendTerminalModelSwitch(terminalId, modelId),
    onSettled: refreshStatus,
  });

  const cancelBlocked = useMutation({
    retry: false,
    mutationFn: () => sendTerminalRawInput(terminalId, '\x1b'),
    onSettled: refreshStatus,
  });

  const openTerminalModel = () => {
    void sendTerminalRawInput(terminalId, '/model\r').catch(() => undefined);
    onSwitchToTerminal();
  };

  const openTerminalResume = () => {
    void sendTerminalOpenResume(terminalId).catch(() => undefined);
    onSwitchToTerminal();
  };

  return { switchModel, cancelBlocked, openTerminalModel, openTerminalResume };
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

  const { snapshot, error, syncing } = useTerminalChatStream(
    terminalId,
    true,
    selectedSession,
    limit,
  );

  const { switchModel, cancelBlocked, openTerminalModel, openTerminalResume } =
    useTerminalChatActions(terminalId, onSwitchToTerminal);

  const mark = snapshot?.mark || harness.mark;
  const name = snapshot?.name || harness.name;
  const interrupt = snapshot?.interrupt ?? harness.interrupt;
  const working = snapshot?.status === 'working';
  const currentLimit = limit ?? INITIAL_LIMIT;
  const canLoadEarlier = Boolean(snapshot?.hasEarlier) && currentLimit < MAX_LIMIT;
  const loadingEarlier = Boolean(limit) && syncing;

  const { viewport, atBottom, onScroll, jumpToBottom } = useChatScroll({
    revision: snapshot?.revision ?? 0,
    canLoadEarlier,
    loadingEarlier,
    onLoadEarlier: () => setLimit(Math.min(currentLimit + LIMIT_STEP, MAX_LIMIT)),
  });

  return (
    <div className="terminal-chat" data-terminal-chat>
      {snapshot?.status === 'blocked' && !snapshot.question && (
        <BlockedBanner
          toolName={snapshot.tools.at(-1)?.name}
          cancelling={cancelBlocked.isPending}
          onCancel={() => cancelBlocked.mutate()}
          onSwitchToTerminal={onSwitchToTerminal}
        />
      )}
      <ChatTranscript
        terminalId={terminalId}
        mark={mark}
        name={name}
        snapshot={snapshot}
        error={error}
        working={working}
        loadingEarlier={loadingEarlier}
        viewport={viewport}
        onScroll={onScroll}
        onSwitchToTerminal={onSwitchToTerminal}
      />
      <ChatFooter
        terminalId={terminalId}
        mark={mark}
        name={name}
        interrupt={interrupt}
        working={working}
        snapshot={snapshot}
        showJumpToLatest={!atBottom && hasTranscriptContent(snapshot, working)}
        onJumpToLatest={jumpToBottom}
        modelSwitching={switchModel.isPending}
        sessionId={selectedSession ?? snapshot?.sessionId ?? null}
        onSelectModel={(modelId) => switchModel.mutate(modelId)}
        onOpenTerminalModel={openTerminalModel}
        onSelectSession={(nextId) => {
          setSelectedSession(nextId);
          setLimit(undefined);

          if (!working && nextId !== snapshot?.sessionId)
            void sendTerminalResumeSession(
              terminalId,
              snapshot?.harness ?? harness.harness,
              nextId,
            ).catch(() => undefined);
        }}
        onOpenTerminalResume={openTerminalResume}
        onSent={jumpToBottom}
      />
    </div>
  );
};
