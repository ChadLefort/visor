import { useMutation, useQuery } from '@tanstack/react-query';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import { contextPercent, contextText } from '@visor/shared/chats/context-usage';
import type { ContextSnapshot } from '@visor/shared/chats/conversation';
import type { SlashCommand } from '@visor/shared/composer/slash-commands';
import { modelReference } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import { parseModelReferenceParts } from '@visor/shared/models/model-preferences';
import {
  modelPickerCommand,
  modelSwitchCommand,
  resumePickerCommand,
  resumeSessionCommand,
  TERMINAL_CHAT_COMMANDS,
  TERMINAL_CHAT_LIMITS,
  terminalMenu,
  terminalThinkingCommand,
} from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatHarness,
  TerminalChatModel,
  TerminalChatSnapshot,
  TerminalMenuItem,
} from '@visor/shared/terminal/terminal-chat';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { toast } from '@visor/ui/toasts/toast';
import { Brain, Gauge } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FC, ReactNode, RefObject, SyntheticEvent } from 'react';
import { Button } from 'react-aria-components';

import { ClaudeArtifactsProvider } from '~/web/artifacts/ClaudeArtifactCard';
import { ComposerForm } from '~/web/conversation/composer/ComposerForm';
import { MessagesSkeleton } from '~/web/conversation/ConversationSkeleton';
import { useScopedFileMentions } from '~/web/conversation/file-mentions/useScopedFileMentions';
import { JumpToLatest } from '~/web/conversation/JumpToLatest';
import { MessageItem } from '~/web/conversation/messages/MessageItem';
import { TimelineItems } from '~/web/conversation/TimelineItems';
import { ModelPicker } from '~/web/runs/model/ModelPicker';
import { ThinkingPicker } from '~/web/runs/model/ThinkingPicker';
import { AccountLimits } from '~/web/runs/statusline/AccountLimits';
import { contextColor } from '~/web/runs/statusline/color';
import { ContextDetails, StatusDetails } from '~/web/runs/statusline/StatusDetails';
import '~/web/conversation/assets/outline.css';
import '~/web/runs/assets/statusline.css';

import { sendTerminalMessage, sendTerminalPrompt, terminalComposerOptions } from './api';
import type { ActiveTerminalChatHarness } from './api';
import { earlierChatLimit, useChatHistory } from './chat-history';
import { TerminalAgentSwitcher } from './TerminalAgentSwitcher';
import { TerminalChatQuestionPrompt } from './TerminalChatQuestionPrompt';
import { TerminalChatQueued } from './TerminalChatQueued';
import { TerminalSessionPicker } from './TerminalSessionPicker';
import { useTerminalChatStream } from './useTerminalChat';

const BOTTOM_SLACK_PX = 24;

const toModelOption = (mark: string, entry: TerminalChatModel): ModelOption => {
  const reference = parseModelReferenceParts(entry.id);
  const id = reference?.modelId ?? entry.id;

  return {
    provider: reference?.provider ?? mark,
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
    const key = modelReference(option.provider, option.id);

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
    resolveId: (option: ModelOption) => {
      const key = modelReference(option.provider, option.id);

      return rawByKey.get(key) ?? (option.provider === mark ? option.id : key);
    },
  };
};

type ChatScrollOptions = {
  canLoadEarlier: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
};

const useChatScroll = ({ canLoadEarlier, loadingEarlier, onLoadEarlier }: ChatScrollOptions) => {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  // The first rows where the last render left them, so rows a page puts above them move the reader
  // with them. Two, as a page that ends in tool calls folds into the first batch and replaces it.
  const leadRows = useRef<{ row: HTMLElement; top: number }[]>([]);
  const [atBottom, setAtBottom] = useState(true);

  useLayoutEffect(() => {
    const element = viewport.current;
    const kept = leadRows.current.find(({ row }) => row.isConnected);

    leadRows.current = [...(content.current?.children ?? [])]
      .slice(0, 2)
      .filter((row) => row instanceof HTMLElement)
      .map((row) => ({ row, top: row.offsetTop }));

    if (!element) return;

    if (following.current) element.scrollTop = element.scrollHeight;
    else if (kept) element.scrollTop += kept.row.offsetTop - kept.top;
  });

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
      element.scrollTop <= element.clientHeight * TERMINAL_CHAT_LIMITS.loadAheadScreens
    ) {
      onLoadEarlier();
    }
  };

  const jumpToBottom = () => {
    const element = viewport.current;

    following.current = true;
    setAtBottom(true);

    if (element) element.scrollTop = element.scrollHeight;
  };

  return { viewport, content, atBottom, onScroll, jumpToBottom };
};

type ContextMeterProps = { context: ContextSnapshot };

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

type TerminalThinkingProps = {
  harness: TerminalChatHarness;
  level?: TerminalChatSnapshot['thinkingLevel'];
  isDisabled: boolean;
  onThinking: (argument: string) => void;
};

const TerminalThinking: FC<TerminalThinkingProps> = ({
  harness,
  level,
  isDisabled,
  onThinking,
}) => {
  const thinking = TERMINAL_CHAT_COMMANDS[harness].thinking;

  if (!thinking) return null;

  if (thinking.levels.length) {
    return (
      <ThinkingPicker
        levels={thinking.levels}
        value={level}
        isDisabled={isDisabled}
        onChange={onThinking}
      />
    );
  }

  return (
    <div className="runtime-segment runtime-thinking">
      <Button
        className="runtime-control"
        aria-label={`Thinking level${level ? ` ${level}` : ''}: open ${thinking.command} in terminal`}
        isDisabled={isDisabled}
        onPress={() => onThinking('')}
      >
        <Brain size={17} />
        <span>{level ?? 'Thinking'}</span>
      </Button>
    </div>
  );
};

type ChatStatuslineProps = {
  harness: TerminalChatHarness;
  mark: string;
  name: string;
  snapshot?: TerminalChatSnapshot;
  activeModel?: string;
  modelSwitching: boolean;
  sessionId: string | null;
  onSelectModel: (modelId: string) => void;
  onOpenTerminalModel: () => void;
  onThinking: (argument: string) => void;
  onSelectSession: (sessionId: string) => void;
  onOpenTerminalResume: () => void;
};

const ChatStatusline: FC<ChatStatuslineProps> = ({
  harness,
  mark,
  name,
  snapshot,
  activeModel,
  modelSwitching,
  sessionId,
  onSelectModel,
  onOpenTerminalModel,
  onThinking,
  onSelectSession,
  onOpenTerminalResume,
}) => {
  const candidates = snapshot?.candidates ?? [];
  const picker = terminalModelPickerData(mark, snapshot?.availableModels ?? [], activeModel);
  const pickerCmd = modelPickerCommand(harness);

  return (
    <div className="runtime-statusline-container">
      <div className="runtime-statusline" aria-label={`${name} session controls`}>
        <div className="runtime-group runtime-group-model">
          <ModelPicker
            models={picker.models}
            selected={picker.selected}
            placeholder={name}
            isDisabled={modelSwitching}
            footerAction={{ label: `Open ${pickerCmd} in terminal`, onPress: onOpenTerminalModel }}
            onChange={(model) => {
              const nextId = picker.resolveId(model);

              if (nextId !== activeModel) onSelectModel(nextId);
            }}
          />
          <TerminalThinking
            harness={harness}
            level={snapshot?.thinkingLevel}
            isDisabled={modelSwitching}
            onThinking={onThinking}
          />
          {snapshot?.context && <ContextMeter context={snapshot.context} />}
          {snapshot?.providerUsage && <AccountLimits usage={snapshot.providerUsage} />}
          {candidates.length > 0 && (
            <TerminalSessionPicker
              harness={harness}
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

type ChatEmptyStateProps = {
  mark: string;
  name: string;
  state?: TerminalChatSnapshot['state'];
  hasCandidates: boolean;
  readOnly: boolean;
  error?: string;
  onSwitchToTerminal: () => void;
};

const ChatEmptyState: FC<ChatEmptyStateProps> = ({
  mark,
  name,
  state,
  hasCandidates,
  readOnly,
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
        ? `New ${name} session. Send a message below, or pick an existing session.`
        : `New ${name} session. Send a message below to start.`
      : readOnly
        ? 'No messages yet.'
        : `Send a message to ${name}.`;

  return (
    <div className="terminal-chat-empty" role="status">
      <ProviderIcon provider={mark} size={24} />
      <p>{message}</p>
    </div>
  );
};

type ChatTranscriptProps = {
  mark: string;
  name: string;
  snapshot?: TerminalChatSnapshot;
  error?: string;
  agents: ReactNode;
  loadingEarlier: boolean;
  viewport: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  onSwitchToTerminal: () => void;
  onOpenArtifact?: (artifact: ClaudeArtifact) => void;
};

const hasTranscriptContent = (snapshot: TerminalChatSnapshot | undefined) => {
  if (!snapshot || snapshot.state === 'waiting' || snapshot.state === 'unsupported') return false;

  return snapshot.messages.length > 0 || snapshot.tools.length > 0;
};

const ChatTranscript: FC<ChatTranscriptProps> = ({
  mark,
  name,
  snapshot,
  error,
  agents,
  loadingEarlier,
  viewport,
  content,
  onScroll,
  onSwitchToTerminal,
  onOpenArtifact,
}) => {
  const showTranscript = hasTranscriptContent(snapshot);

  return (
    <div className="terminal-chat-scroll-wrap">
      {agents}
      {loadingEarlier && (
        <div className="terminal-chat-loading-earlier" role="status">
          Loading earlier…
        </div>
      )}
      <div
        ref={viewport}
        className="terminal-chat-messages"
        data-agents={Boolean(agents) || undefined}
        role="region"
        aria-label={`${name} chat messages`}
        onScroll={onScroll}
      >
        {showTranscript && snapshot ? (
          <ClaudeArtifactsProvider artifacts={snapshot.artifacts ?? []} onOpen={onOpenArtifact}>
            <div ref={content} className="timeline-content">
              <TimelineItems
                messages={snapshot.messages}
                tools={snapshot.tools}
                running={false}
                streaming={false}
                renderMessage={(item) => (
                  <MessageItem
                    message={item.message}
                    liveTool={item.liveTool}
                    assistant={{ name, avatar: <ProviderIcon provider={mark} size={18} /> }}
                  />
                )}
              />
            </div>
          </ClaudeArtifactsProvider>
        ) : !snapshot && !error ? (
          <MessagesSkeleton label={`Waiting for ${name}...`} />
        ) : (
          <ChatEmptyState
            mark={mark}
            name={name}
            state={snapshot?.state}
            hasCandidates={Boolean(snapshot?.candidates.length)}
            readOnly={Boolean(snapshot?.agentId)}
            error={error}
            onSwitchToTerminal={onSwitchToTerminal}
          />
        )}
      </div>
    </div>
  );
};

const useChatComposer = (terminalId: string, onSent: () => void) => {
  const [draft, setDraft] = useState('');

  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The terminal's chat and harness streams push what typing changes.
  const send = useMutation({
    retry: false,
    mutationFn: (text: string) => sendTerminalMessage(terminalId, text),
    onSuccess: onSent,
    onError: (_error, sent) => {
      setDraft((current) => (current ? current : sent));
    },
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

  return { draft, setDraft, send, submitPrompt, sendVoice };
};

type ChatFooterProps = {
  terminalId: string;
  name: string;
  question?: TerminalChatSnapshot['question'];
  queued: TerminalChatSnapshot['queued'];
  canSendNow: boolean;
  readOnly: boolean;
  commands: (skills: TerminalMenuItem[]) => SlashCommand[];
  showJumpToLatest: boolean;
  onJumpToLatest: () => void;
  statusline: ReactNode;
  onSent: () => void;
};

const ChatFooter: FC<ChatFooterProps> = ({
  terminalId,
  name,
  question,
  queued,
  canSendNow,
  readOnly,
  commands,
  showJumpToLatest,
  onJumpToLatest,
  statusline,
  onSent,
}) => {
  const { draft, setDraft, send, submitPrompt, sendVoice } = useChatComposer(terminalId, onSent);
  const composer = useQuery(terminalComposerOptions(terminalId)).data;
  const directory = composer?.folder ?? undefined;
  const skills = composer?.skills ?? [];
  const fileMentions = useScopedFileMentions(directory);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitPrompt();
  };

  return (
    <div className="terminal-chat-composer-wrap">
      <JumpToLatest shown={showJumpToLatest && !question} onJump={onJumpToLatest} />
      {queued.length > 0 && !question && (
        <TerminalChatQueued
          terminalId={terminalId}
          queued={queued}
          name={name}
          canSendNow={canSendNow}
        />
      )}
      {question && (
        <TerminalChatQuestionPrompt
          key={question.id}
          terminalId={terminalId}
          question={question}
          onSent={onSent}
        />
      )}
      <div hidden={Boolean(question) || readOnly}>
        <ComposerForm
          content={draft}
          onChange={setDraft}
          onSubmit={onSubmit}
          authenticated
          pending={send.isPending}
          sendDisabled={!draft.trim() || send.isPending}
          error={send.error}
          label={`Message ${name}`}
          placeholder={`Message ${name}...`}
          commands={commands(skills)}
          fileMentions={directory ? fileMentions : undefined}
          onVoice={sendVoice}
        >
          {statusline}
        </ComposerForm>
      </div>
    </div>
  );
};

const menuCommand = (
  { name, description, typed, argument, searchOnly, showsInTerminal }: TerminalMenuItem,
  terminalId: string,
  onSwitchToTerminal: () => void,
): SlashCommand => ({
  name,
  description,
  typed,
  ...(argument ? { argument } : {}),
  ...(searchOnly ? { searchOnly } : {}),
  run: (given) => {
    void sendTerminalPrompt(terminalId, given ? `${typed} ${given}` : typed).catch(
      (error: unknown) => toast.error(`Couldn't send ${typed}`, { error }),
    );

    if (showsInTerminal && !given) onSwitchToTerminal();
  },
});

type PendingModel = {
  target: string;
  from?: string;
  sessionId: string | null;
};

const useTerminalChatActions = (
  terminalId: string,
  activeHarness: TerminalChatHarness,
  snapshot: TerminalChatSnapshot | undefined,
  onSwitchToTerminal: () => void,
) => {
  const [pendingModel, setPendingModel] = useState<PendingModel>();

  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The terminal's chat and harness streams push what typing changes.
  const switchModel = useMutation({
    retry: false,
    mutationFn: (command: string) => sendTerminalPrompt(terminalId, command),
    onError: (error) => {
      setPendingModel(undefined);
      toast.error("Couldn't switch model", { error });
    },
  });

  const activeSessionId = snapshot?.sessionId ?? null;

  const activeModel =
    pendingModel &&
    pendingModel.sessionId === activeSessionId &&
    snapshot?.model === pendingModel.from
      ? pendingModel.target
      : snapshot?.model;

  const openTerminalModel = () => {
    void sendTerminalPrompt(terminalId, modelPickerCommand(activeHarness)).catch((error: unknown) =>
      toast.error("Couldn't open model picker in terminal", { error }),
    );
    onSwitchToTerminal();
  };

  const thinking = (argument: string) => {
    const typed = terminalThinkingCommand(activeHarness, argument);

    if (!typed) return;

    if ('error' in typed) {
      toast.info(typed.error);

      return;
    }

    void sendTerminalPrompt(terminalId, typed.command).catch((error: unknown) =>
      toast.error("Couldn't change the thinking level", { error }),
    );

    if (!argument.trim()) onSwitchToTerminal();
  };

  const commands = (skills: TerminalMenuItem[]): SlashCommand[] =>
    [...terminalMenu(activeHarness), ...skills].map((item) =>
      item.thinking
        ? { ...menuCommand(item, terminalId, onSwitchToTerminal), run: thinking }
        : menuCommand(item, terminalId, onSwitchToTerminal),
    );

  const selectModel = (modelId: string) => {
    const command = modelSwitchCommand(modelId, activeHarness);

    if (!command) {
      openTerminalModel();

      return;
    }

    setPendingModel(
      modelId === snapshot?.model
        ? undefined
        : { target: modelId, from: snapshot?.model, sessionId: activeSessionId },
    );
    switchModel.mutate(command);
  };

  return {
    activeModel,
    selectModel,
    modelSwitching: switchModel.isPending,
    openTerminalModel,
    thinking,
    commands,
  };
};

const useTerminalChatSession = (
  terminalId: string,
  status: ActiveTerminalChatHarness,
  onSwitchToTerminal: () => void,
) => {
  const [selectedSession, setSelectedSession] = useState<string>();
  const [selectedAgent, setSelectedAgent] = useState<string>();
  const [limit, setLimit] = useState<number>();

  const stream = useTerminalChatStream(terminalId, {
    sessionId: selectedSession,
    agentId: selectedAgent,
    limit,
  });

  const snapshot = useChatHistory(stream.snapshot);
  const harness = snapshot?.harness ?? status.harness;

  // oxlint-disable-next-line visor/comments -- Claude Code's /clear starts another session
  // The agent has moved on from the session picked here, as `/clear` does.
  if (selectedSession && snapshot && !stream.syncing && snapshot.sessionId !== selectedSession) {
    setSelectedSession(undefined);
  }

  const earlierLimit = snapshot?.hasEarlier
    ? earlierChatLimit(
        limit ?? TERMINAL_CHAT_LIMITS.default,
        snapshot.messages.length,
        TERMINAL_CHAT_LIMITS,
      )
    : undefined;

  const loadingEarlier = Boolean(limit) && stream.syncing;

  const loadEarlier = () => {
    if (earlierLimit) setLimit(earlierLimit);
  };

  const openTerminalResume = () => {
    void sendTerminalPrompt(terminalId, resumePickerCommand(harness)).catch((error: unknown) =>
      toast.error("Couldn't open session picker in terminal", { error }),
    );
    onSwitchToTerminal();
  };

  const selectSession = (nextId: string) => {
    const previous = snapshot?.sessionId;

    if (nextId === previous) return;

    const command = resumeSessionCommand(harness, nextId);

    if (!command) {
      openTerminalResume();

      return;
    }

    setSelectedSession(nextId);
    setSelectedAgent(undefined);
    setLimit(undefined);
    void sendTerminalPrompt(terminalId, command).catch((error: unknown) => {
      setSelectedSession(previous ?? undefined);
      toast.error("Couldn't resume session in terminal", { error });
    });
  };

  const selectAgent = (agentId: string | undefined) => {
    setSelectedAgent(agentId);
    setLimit(undefined);
  };

  return {
    snapshot,
    harness,
    error: snapshot?.error,
    sessionId: selectedSession ?? snapshot?.sessionId ?? null,
    canLoadEarlier: earlierLimit !== undefined,
    loadingEarlier,
    loadEarlier,
    selectSession,
    selectAgent,
    openTerminalResume,
  };
};

type TerminalChatViewProps = {
  terminalId: string;
  harness: ActiveTerminalChatHarness;
  onSwitchToTerminal: () => void;
  onOpenArtifact?: (artifact: ClaudeArtifact) => void;
};

export const TerminalChatView: FC<TerminalChatViewProps> = ({
  terminalId,
  harness,
  onSwitchToTerminal,
  onOpenArtifact,
}) => {
  const session = useTerminalChatSession(terminalId, harness, onSwitchToTerminal);
  const { snapshot, harness: activeHarness } = session;
  const actions = useTerminalChatActions(terminalId, activeHarness, snapshot, onSwitchToTerminal);

  const mark = snapshot?.mark || harness.mark;
  const name = snapshot?.name || harness.name;

  const { viewport, content, atBottom, onScroll, jumpToBottom } = useChatScroll({
    canLoadEarlier: session.canLoadEarlier,
    loadingEarlier: session.loadingEarlier,
    onLoadEarlier: session.loadEarlier,
  });

  return (
    <div className="terminal-chat" data-terminal-chat>
      <ChatTranscript
        mark={mark}
        name={name}
        snapshot={snapshot}
        error={session.error}
        agents={
          snapshot && (snapshot.agents.length > 0 || snapshot.workflows?.length) ? (
            <TerminalAgentSwitcher
              agents={snapshot.agents}
              workflows={snapshot.workflows ?? []}
              shownId={snapshot.agentId}
              onSelect={session.selectAgent}
            />
          ) : null
        }
        loadingEarlier={session.loadingEarlier}
        viewport={viewport}
        content={content}
        onScroll={onScroll}
        onSwitchToTerminal={onSwitchToTerminal}
        onOpenArtifact={onOpenArtifact}
      />
      <ChatFooter
        terminalId={terminalId}
        name={name}
        question={snapshot?.question}
        queued={snapshot?.queued ?? []}
        canSendNow={snapshot?.canSendNow ?? false}
        readOnly={Boolean(snapshot?.agentId)}
        commands={actions.commands}
        showJumpToLatest={!atBottom && hasTranscriptContent(snapshot)}
        onJumpToLatest={jumpToBottom}
        onSent={jumpToBottom}
        statusline={
          <ChatStatusline
            harness={activeHarness}
            mark={mark}
            name={name}
            snapshot={snapshot}
            activeModel={actions.activeModel}
            modelSwitching={actions.modelSwitching}
            sessionId={session.sessionId}
            onSelectModel={actions.selectModel}
            onOpenTerminalModel={actions.openTerminalModel}
            onThinking={actions.thinking}
            onSelectSession={session.selectSession}
            onOpenTerminalResume={session.openTerminalResume}
          />
        }
      />
    </div>
  );
};
