import { createHash } from 'node:crypto';
import { dirname } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { ContextSnapshot } from '@visor/shared/chats/conversation';
import type { Message } from '@visor/shared/chats/transcript';
import { parseModelReferenceParts } from '@visor/shared/models/model-preferences';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import type { RexStatus } from '@visor/shared/rex/rex';
import {
  chatHarnessForProgram,
  chatHarnessInfo,
  TERMINAL_CHAT_LIMITS,
} from '@visor/shared/terminal/terminal-chat';
import type {
  TerminalChatAgent,
  TerminalChatApproval,
  TerminalChatHarness,
  TerminalChatKeyStep,
  TerminalChatModel,
  TerminalChatQueued,
  TerminalChatSent,
  TerminalChatSession,
  TerminalChatSnapshot,
  TerminalChatState,
  TerminalChatWorkflow,
} from '@visor/shared/terminal/terminal-chat';

import { homeDirectory } from '~/server/runtime/home';
import { createSerial, serialize } from '~/server/runtime/serialize';
import { encodeKeyStep, GAP_AFTER_MS } from '~/server/terminals/key-steps';
import type { Pause } from '~/server/terminals/key-steps';

import { antigravityAdapter } from './adapters/antigravity';
import { claudeAdapter } from './adapters/claude';
import { codexAdapter } from './adapters/codex';
import { opencodeAdapter } from './adapters/opencode';
import { piAdapter } from './adapters/pi';
import type {
  FileTranscriptAdapter,
  ParsedTranscript,
  ScreenApproval,
  TranscriptAdapter,
  TranscriptCandidate,
  TranscriptReader,
  TranscriptSubagent,
} from './adapters/types';
import { createLocalImageLoader } from './images';
import type { LocalImageLoader } from './images';
import { createSessionMatcher } from './match';
import type { OpenFilesReader, ScreenTextReader } from './match';
import { createTerminalModelCatalog } from './models';
import type { TerminalModelCatalog, TerminalModelCatalogOptions } from './models';
import { readPrompt } from './prompt';
import type { BlockedPrompt } from './prompt';
import { createQueuedPrompts } from './queued';
import type { QueuedPrompts } from './queued';
import { assertSafeTranscriptFile, DEFAULT_MAX_BYTES, readBoundedTail, readRange } from './safe-fs';
import { agentStatus, shownTranscript } from './subagents';
import { typeSteps } from './typing';
import { watchTranscript } from './watcher';

const logger = getLogger(['visor', 'terminal-chat']);

const PEEK_LIMIT = 40;

const ADAPTERS: Record<TerminalChatHarness, TranscriptAdapter> = {
  claude: claudeAdapter,
  pi: piAdapter,
  codex: codexAdapter,
  antigravity: antigravityAdapter,
  opencode: opencodeAdapter,
};

type TypingTarget = {
  paneKey: string;
  write: (data: string) => unknown;
  program?: () => Promise<string>;
  readScreen?: ScreenTextReader;
};

type SendNowTarget = Pick<TypingTarget, 'paneKey' | 'write'> & {
  program: () => Promise<string>;
};

export type FollowPaneTarget = {
  paneKey: string;
  program: string;
  cwd?: string;
  pid?: number;
  status?: () => RexStatus;
  subscribeStatus?: (cb: (status: RexStatus) => void) => () => void;
  readScreen?: ScreenTextReader;
  sessionId?: string;
  agentId?: string;
  limit?: number;
};

const toSessionList = (candidates: readonly TranscriptCandidate[]): TerminalChatSession[] =>
  candidates.map((candidate) => ({
    id: candidate.id,
    ...(candidate.title ? { title: candidate.title } : {}),
    label: candidate.title?.trim() || candidate.id.slice(0, 12),
    updatedAt: new Date(candidate.updatedAt).toISOString(),
  }));

const emptyTranscript = (): ParsedTranscript => ({
  messages: [],
  tools: [],
  hasEarlier: false,
});

const unsupportedSnapshot = (program: string, status?: RexStatus): TerminalChatSnapshot => ({
  harness: null,
  mark: '',
  name: program,
  interrupt: 'ctrl-c',
  ...(status ? { status } : {}),
  sessionId: null,
  agentId: null,
  agents: [],
  messages: [],
  queued: [],
  tools: [],
  hasEarlier: false,
  candidates: [],
  state: 'unsupported',
  revision: 1,
});

type TailState = {
  filePath?: string;
  offset: number;
  raw: string;
  reader?: TranscriptReader;
  parsed?: ParsedTranscript;
};

const resetTail = (tail: TailState) => {
  tail.filePath = undefined;
  tail.offset = 0;
  tail.raw = '';
  tail.reader = undefined;
  tail.parsed = undefined;
};

// Room to grow past the most that is read at first, so a long transcript isn't read whole for each line added.
const TAIL_ROOM_BYTES = DEFAULT_MAX_BYTES / 4;

const startTail = async (adapter: FileTranscriptAdapter, filePath: string, tail: TailState) => {
  const { text, offset } = await readBoundedTail(filePath);
  const reader = adapter.open();

  reader.add(text);
  tail.filePath = filePath;
  tail.offset = offset;
  tail.raw = text;
  tail.reader = reader;
  tail.parsed = undefined;

  return reader;
};

const followTail = async (adapter: FileTranscriptAdapter, filePath: string, tail: TailState) => {
  if (tail.filePath !== filePath || !tail.reader) return startTail(adapter, filePath, tail);

  const next = await readRange(filePath, tail.offset);

  if (next.reset || tail.raw.length + next.text.length > DEFAULT_MAX_BYTES + TAIL_ROOM_BYTES) {
    return startTail(adapter, filePath, tail);
  }

  if (next.text) {
    tail.reader.add(next.text);
    tail.offset = next.offset;
    tail.raw += next.text;
    tail.parsed = undefined;
  }

  return tail.reader;
};

type SnapshotFields = {
  harness: TerminalChatHarness;
  status?: RexStatus;
  promptId?: string;
  error?: string;
  sessionId: string | null;
  agentId: string | null;
  agents: TerminalChatAgent[];
  workflows?: TerminalChatWorkflow[];
  approval?: TerminalChatApproval;
  parsed: ParsedTranscript;
  queued: TerminalChatQueued[];
  canSend?: boolean;
  availableModels: TerminalChatModel[];
  context?: ContextSnapshot;
  providerUsage?: ProviderUsageSnapshot;
  candidates: TerminalChatSession[];
  state: TerminalChatState;
};

const buildContext = (
  { harness, modelCatalog }: Pick<FollowerContext, 'harness' | 'modelCatalog'>,
  parsed: ParsedTranscript,
): ContextSnapshot | undefined => {
  const windowSize = parsed.contextWindow ?? modelCatalog.contextWindow(harness, parsed.model);

  if (parsed.contextTokens === undefined && windowSize === null) return undefined;

  return {
    tokens: parsed.contextTokens ?? null,
    window: windowSize,
    estimated: false,
  };
};

// oxlint-disable-next-line visor/comments
// The keys that take queued messages answer a question or approval on screen instead, Esc ends a
// turn a message to an idle agent just started, and a subagent shown has no queue of its own.
const canSendNow = ({ harness, status, parsed, agentId, canSend }: SnapshotFields) =>
  Boolean(ADAPTERS[harness].sendNow) &&
  (!status || status === 'working') &&
  !parsed.question &&
  !agentId &&
  canSend;

const buildSnapshot = (fields: SnapshotFields, revision: number): TerminalChatSnapshot => {
  const info = chatHarnessInfo(fields.harness);

  return {
    harness: fields.harness,
    mark: info.mark,
    name: info.name,
    interrupt: info.interrupt,
    ...(fields.status ? { status: fields.status } : {}),
    ...(fields.promptId ? { promptId: fields.promptId } : {}),
    ...(fields.error ? { error: fields.error } : {}),
    sessionId: fields.sessionId,
    agentId: fields.agentId,
    agents: fields.agents,
    ...(fields.workflows?.length ? { workflows: fields.workflows } : {}),
    ...(fields.parsed.model ? { model: fields.parsed.model } : {}),
    ...(fields.availableModels.length > 0 ? { availableModels: fields.availableModels } : {}),
    ...(fields.context ? { context: fields.context } : {}),
    ...(fields.providerUsage ? { providerUsage: fields.providerUsage } : {}),
    ...(fields.parsed.thinkingLevel ? { thinkingLevel: fields.parsed.thinkingLevel } : {}),
    ...(fields.parsed.question ? { question: fields.parsed.question } : {}),
    ...(fields.approval ? { approval: fields.approval } : {}),
    messages: fields.parsed.messages,
    ...(fields.parsed.artifacts?.length ? { artifacts: fields.parsed.artifacts } : {}),
    queued: fields.queued,
    ...(canSendNow(fields) ? { canSendNow: true } : {}),
    tools: fields.parsed.tools,
    hasEarlier: fields.parsed.hasEarlier,
    candidates: fields.candidates,
    state: fields.state,
    revision,
  };
};

type ProviderUsageReader = (selection?: {
  provider: string;
  modelId?: string;
}) => ProviderUsageSnapshot;

type FollowerContext = {
  harness: TerminalChatHarness;
  adapter: TranscriptAdapter;
  target: FollowPaneTarget;
  matcher: ReturnType<typeof createSessionMatcher>;
  modelCatalog: TerminalModelCatalog;
  imageLoader: LocalImageLoader;
  queued: QueuedPrompts;
  providerUsage?: ProviderUsageReader;
  home: () => string;
  debounceMs: number;
  pollMs: number;
  onSnapshot: (snapshot: TerminalChatSnapshot) => void;
};

const createEmitter = (
  harness: TerminalChatHarness,
  onSnapshot: (snapshot: TerminalChatSnapshot) => void,
) => {
  let revision = 0;
  let lastFingerprint = '';
  let lastFields: SnapshotFields | undefined;

  const emit = (fields: SnapshotFields) => {
    lastFields = fields;

    const fingerprint = JSON.stringify(fields);

    if (fingerprint === lastFingerprint) return;

    lastFingerprint = fingerprint;
    revision += 1;
    onSnapshot(buildSnapshot(fields, revision));
  };

  return {
    emit,
    fail: (error: string, status?: RexStatus) =>
      emit({
        ...(lastFields ?? {
          harness,
          sessionId: null,
          agentId: null,
          agents: [],
          parsed: emptyTranscript(),
          queued: [],
          availableModels: [],
          candidates: [],
          state: 'waiting',
        }),
        status,
        promptId: undefined,
        error,
      }),
  };
};

const blockedPrompt = async (
  { getStatus, context: { target, adapter } }: PaneRefreshState,
  parsed: Pick<ParsedTranscript, 'question' | 'tools'>,
) =>
  getStatus() === 'blocked'
    ? readPrompt(target.paneKey, parsed, adapter, () => target.readScreen?.())
    : undefined;

const shownApproval = ({ name, detail }: ScreenApproval): TerminalChatApproval => ({
  title: name.endsWith('?') ? name : `${name} needs approval`,
  ...(detail ? { detail } : {}),
});

const promptFields = (
  state: PaneRefreshState,
  { queue: _queue, ...parsed }: ParsedTranscript,
  prompt: BlockedPrompt | undefined,
) => {
  if (state.context.adapter.screenApproval) state.followScreen();

  return {
    promptId: prompt?.promptId,
    parsed: prompt?.question ? { ...parsed, question: prompt.question } : parsed,
    ...(prompt?.approval ? { approval: shownApproval(prompt.approval) } : {}),
  };
};

const letters = (text: string) => text.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');

// Claude Code's screen drops Markdown's marks and wraps lines to the pane, so only its letters can match the transcript.
const SCREEN_MATCH_LETTERS = 60;

const writtenReply = (messages: readonly Message[], reply: string) => {
  const start = letters(reply).slice(0, SCREEN_MATCH_LETTERS);

  return messages.some(
    ({ role, text }) => role === 'assistant' && text && letters(text).includes(start),
  );
};

// oxlint-disable-next-line visor/comments
// Its letters name a reply, since the pane wraps it again whenever its width changes.
const screenMessage = (reply: string): Message => ({
  id: `screen-reply-${createHash('sha256').update(letters(reply)).digest('hex').slice(0, 16)}`,
  role: 'assistant',
  text: reply,
});

const withScreenReplies = <T extends ParsedTranscript>(
  parsed: T,
  replies: readonly string[],
): T => {
  const unwritten = replies.filter((reply) => !writtenReply(parsed.messages, reply));

  if (unwritten.length === 0) return parsed;

  return { ...parsed, messages: [...parsed.messages, ...unwritten.map(screenMessage)] };
};

type PaneRefreshState = {
  context: FollowerContext;
  limit: number;
  tail: TailState;
  emitter: ReturnType<typeof createEmitter>;
  isClosed: () => boolean;
  getStatus: () => RexStatus | undefined;
  rebindWatcher: (dir: string, filePath?: string, extraPaths?: readonly string[]) => void;
  scheduleRefresh: () => void;
  // oxlint-disable-next-line visor/comments -- what Rex reports
  /** Rex says a pane is blocked, but not when it moves on to its next prompt. */
  followScreen: () => void;
  screenReplies: () => readonly string[];
};

const providerOf = (model?: string) => parseModelReferenceParts(model)?.provider;

const USAGE_PROVIDERS: Record<TerminalChatHarness, (model?: string) => string | undefined> = {
  claude: () => 'claude-code',
  codex: () => 'openai-codex',
  antigravity: () => 'antigravity',
  pi: providerOf,
  opencode: providerOf,
};

const resolveModelsAndUsage = (
  context: FollowerContext,
  currentHome: string,
  rawModel: string | undefined,
  onModelsLoaded: () => void,
) => {
  const { models: availableModels, model } = context.modelCatalog.peek(
    context.harness,
    currentHome,
    rawModel,
    onModelsLoaded,
  );

  const usageProvider = USAGE_PROVIDERS[context.harness](model);

  const providerUsage =
    usageProvider && context.providerUsage
      ? context.providerUsage({ provider: usageProvider, modelId: model })
      : undefined;

  return { availableModels, model, providerUsage };
};

const emitWaitingSnapshot = async (
  state: PaneRefreshState,
  currentHome: string,
  root: string,
  candidates: readonly TranscriptCandidate[],
  onModelsLoaded: () => void,
) => {
  const { context, limit, tail, emitter, isClosed, getStatus, rebindWatcher } = state;
  const extraPaths = context.adapter.extraWatchPaths?.(null, currentHome) ?? [];
  const base = context.adapter.parse?.('', limit) ?? emptyTranscript();

  const enriched = context.adapter.enrich
    ? await context.adapter.enrich(base, {
        sessionId: null,
        raw: '',
        home: currentHome,
        limit,
        pid: context.target.pid,
      })
    : base;

  if (isClosed()) return;

  const { availableModels, model, providerUsage } = resolveModelsAndUsage(
    context,
    currentHome,
    enriched.model,
    onModelsLoaded,
  );

  const prompt = await blockedPrompt(state, enriched);

  if (isClosed()) return;

  resetTail(tail);
  rebindWatcher(root, undefined, extraPaths);
  emitter.emit({
    harness: context.harness,
    status: getStatus(),
    ...promptFields(state, model ? { ...enriched, model } : enriched, prompt),
    sessionId: null,
    agentId: null,
    agents: [],
    queued: context.queued.observe(context.target.paneKey, null, [], enriched.queue),
    canSend: context.queued.canSendNow(context.target.paneKey),
    availableModels,
    providerUsage,
    candidates: toSessionList(candidates),
    state: 'waiting',
  });
};

const readTranscript = async (
  state: PaneRefreshState,
  currentHome: string,
  root: string,
  transcript: TranscriptCandidate,
  agentId: string | undefined,
): Promise<ParsedTranscript | undefined> => {
  const { context, limit, tail, isClosed } = state;
  let raw = '';
  let base: ParsedTranscript;

  if (context.adapter.readSession) {
    resetTail(tail);
    base = await context.adapter.readSession(transcript.id, currentHome, limit);
  } else {
    const safe = await assertSafeTranscriptFile(root, transcript.filePath).catch(() => undefined);

    if (safe) {
      const reader = await followTail(context.adapter, safe.path, tail);

      if (isClosed()) return undefined;

      raw = tail.raw;
      base = tail.parsed ??= reader.parse(limit, agentId);
    } else {
      base = context.adapter.parse('', limit, agentId);
    }
  }

  if (isClosed()) return undefined;

  return context.adapter.enrich
    ? await context.adapter.enrich(base, {
        sessionId: transcript.id,
        raw,
        home: currentHome,
        limit,
        pid: context.target.pid,
      })
    : base;
};

const readAgentMessages = async (
  context: FollowerContext,
  home: string,
  agents: readonly TranscriptSubagent[],
  limit: number,
) => {
  const read = async (agent: TranscriptSubagent) => {
    const parsed = context.adapter.readSession
      ? await context.adapter.readSession(agent.id, home, limit)
      : context.adapter.parse((await readBoundedTail(agent.filePath)).text, limit, agent.id);

    return parsed.messages;
  };

  // oxlint-disable-next-line visor/comments
  // A subagent's transcript can go away between listing it and reading it.
  return (await Promise.all(agents.map((agent) => read(agent).catch(() => [])))).flat();
};

const loadSelected = async (
  state: PaneRefreshState,
  currentHome: string,
  root: string,
  selected: TranscriptCandidate,
) => {
  const { context, isClosed, rebindWatcher } = state;

  const shown = await shownTranscript(
    context.adapter,
    selected,
    currentHome,
    context.target.agentId,
    context.target.pid,
  );

  const { transcript, agent } = shown;
  const since = context.queued.waitingSince(context.target.paneKey);

  const touched =
    since === undefined
      ? []
      : shown.subagents.filter((other) => other.id !== agent?.id && other.updatedAt >= since);

  if (isClosed()) return undefined;

  rebindWatcher(dirname(transcript.filePath), transcript.filePath, [
    ...(context.adapter.extraWatchPaths?.(transcript.id, currentHome) ?? []),
    ...shown.watchPaths,
    ...touched.map(({ filePath }) => filePath),
  ]);

  const [enriched, elsewhere] = await Promise.all([
    readTranscript(state, currentHome, root, transcript, agent?.id),
    readAgentMessages(context, currentHome, touched, state.limit),
  ]);

  if (!enriched || isClosed()) return undefined;

  const messages = await context.imageLoader.attach(
    root,
    enriched.messages,
    enriched.pendingImages,
  );

  return { shown, agent, enriched, messages, elsewhere };
};

type LoadedTranscript = NonNullable<Awaited<ReturnType<typeof loadSelected>>>;

const noteQueued = (
  { queued, target: { paneKey } }: PaneRefreshState['context'],
  session: string,
  { agent, enriched, messages, elsewhere }: LoadedTranscript,
) => {
  const waiting = agent ? [] : queued.observe(paneKey, session, messages, enriched.queue);

  if (enriched.queue) return waiting;

  return queued.observeAgents(paneKey, session, agent ? [...messages, ...elsewhere] : elsewhere);
};

const emitSelectedSnapshot = async (
  state: PaneRefreshState,
  currentHome: string,
  root: string,
  selected: TranscriptCandidate,
  matchState: TerminalChatState,
  candidates: readonly TranscriptCandidate[],
  onModelsLoaded: () => void,
) => {
  const { context, emitter, isClosed, getStatus } = state;
  const loaded = await loadSelected(state, currentHome, root, selected);

  if (!loaded || isClosed()) return;

  const { shown, agent, enriched, messages } = loaded;

  const { availableModels, model, providerUsage } = resolveModelsAndUsage(
    context,
    currentHome,
    enriched.model,
    onModelsLoaded,
  );

  const parsed = model ? { ...enriched, model, messages } : { ...enriched, messages };
  // A subagent's transcript is only read: what the pane asks is the session's to answer.
  const prompt = agent ? undefined : await blockedPrompt(state, parsed);

  if (isClosed()) return;

  emitter.emit({
    harness: context.harness,
    status: agent ? agentStatus(agent.state) : getStatus(),
    ...promptFields(
      state,
      agent ? { ...parsed, question: undefined } : withScreenReplies(parsed, state.screenReplies()),
      prompt,
    ),
    sessionId: selected.id,
    agentId: agent?.id ?? null,
    agents: shown.agents,
    workflows: shown.workflows,
    queued: noteQueued(context, selected.id, loaded),
    canSend: context.queued.canSendNow(context.target.paneKey),
    availableModels,
    context: buildContext(context, parsed),
    providerUsage,
    candidates: toSessionList(candidates),
    state: matchState,
  });
};

const refreshPane = async (state: PaneRefreshState) => {
  const { context, isClosed, scheduleRefresh } = state;

  if (isClosed()) return;

  const currentHome = context.home();
  const root = context.adapter.rootDir(currentHome);

  const match = await context.matcher.resolve({
    paneKey: context.target.paneKey,
    adapter: context.adapter,
    cwd: context.target.cwd,
    home: currentHome,
    pid: context.target.pid,
    requestedSessionId: context.target.sessionId,
    readScreen: context.target.readScreen,
  });

  if (isClosed()) return;

  const onModelsLoaded = () => {
    if (!isClosed()) scheduleRefresh();
  };

  if (!match.selected) {
    await emitWaitingSnapshot(state, currentHome, root, match.candidates, onModelsLoaded);

    return;
  }

  await emitSelectedSnapshot(
    state,
    currentHome,
    root,
    match.selected,
    match.state,
    match.candidates,
    onModelsLoaded,
  );
};

// oxlint-disable-next-line visor/comments
// A working pane's transcript can sit unwritten for as long as a tool call runs, so its screen is read meanwhile.
const createScreenReader = (context: FollowerContext, onChange: () => void) => {
  let replies: readonly string[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;
  let generation = 0;
  let reading = false;

  const read = async () => {
    if (reading) return;

    const started = generation;

    reading = true;

    const screen = await Promise.resolve()
      .then(() => context.target.readScreen?.())
      .catch(() => undefined)
      .finally(() => {
        reading = false;
      });

    const next = screen ? (context.adapter.screenReplies?.(screen) ?? []) : [];

    if (started !== generation || JSON.stringify(next) === JSON.stringify(replies)) return;

    replies = next;
    onChange();
  };

  const stop = () => {
    generation += 1;
    clearInterval(timer);
    timer = undefined;
    replies = [];
  };

  const follow = (status: RexStatus | undefined) => {
    if (status !== 'working' || !context.adapter.screenReplies || !context.target.readScreen) {
      stop();

      return;
    }

    timer ??= setInterval(() => void read(), context.pollMs);
  };

  const firstRead = async () => {
    if (!timer) return;

    let wait: ReturnType<typeof setTimeout> | undefined;

    await Promise.race([
      read(),
      new Promise<void>((resolve) => {
        wait = setTimeout(resolve, context.pollMs);
      }),
    ]);
    clearTimeout(wait);
  };

  return { current: () => replies, follow, firstRead, stop };
};

const startPaneFollower = (context: FollowerContext) => {
  const { target, matcher, debounceMs, pollMs, onSnapshot } = context;
  const limit = target.limit ?? TERMINAL_CHAT_LIMITS.default;
  const serial = createSerial();
  const tail: TailState = { offset: 0, raw: '' };
  const emitter = createEmitter(context.harness, onSnapshot);

  let closed = false;
  let status = target.status?.();
  let watchedTarget = '';
  let activeWatcher: ReturnType<typeof watchTranscript> | undefined;
  let reread: ReturnType<typeof setTimeout> | undefined;

  const rebindWatcher = (dir: string, filePath?: string, extraPaths: readonly string[] = []) => {
    const key = [dir, filePath ?? '', ...extraPaths].join('\0');

    if (key === watchedTarget) return;

    watchedTarget = key;
    activeWatcher?.close();
    activeWatcher = watchTranscript({
      dir,
      filePath,
      extraPaths,
      debounceMs,
      pollMs,
      onChange: () => void refresh(),
    });
  };

  const refresh = (): Promise<void> =>
    serial(() =>
      refreshPane({
        context,
        limit,
        tail,
        emitter,
        isClosed: () => closed,
        getStatus: () => status,
        rebindWatcher,
        scheduleRefresh: () => void refresh(),
        screenReplies: screenReplies.current,
        followScreen: () => {
          if (status !== 'blocked') return;

          clearTimeout(reread);
          reread = setTimeout(() => {
            if (!closed) void refresh();
          }, pollMs);
        },
      }).catch((error: unknown) => {
        logger.warn('Could not read the transcript for {paneKey}: {error}', {
          paneKey: target.paneKey,
          error,
        });

        if (!closed) emitter.fail("Couldn't read this agent's transcript.", status);
      }),
    );

  const screenReplies = createScreenReader(context, () => {
    if (!closed) void refresh();
  });

  const stopStatus = target.subscribeStatus?.((nextStatus) => {
    status = nextStatus;
    screenReplies.follow(status);

    // A blocked pane's prompt id comes from its transcript or screen, so the status alone won't do.
    if (!closed) void refresh();
  });

  const stopQueued = context.queued.follow(target.paneKey, () => {
    if (!closed) void refresh();
  });

  matcher.retain(target.paneKey);
  screenReplies.follow(status);
  void screenReplies.firstRead().then(() => {
    if (!closed) void refresh();
  });

  return () => {
    closed = true;
    clearTimeout(reread);
    screenReplies.stop();
    stopStatus?.();
    stopQueued();
    activeWatcher?.close();
    matcher.release(target.paneKey);
  };
};

export type PeekPaneTarget = {
  paneKey: string;
  program: string;
  cwd?: string;
  pid?: number;
};

export type TerminalChatPeek = {
  harness: TerminalChatHarness;
  name: string;
  question?: ParsedTranscript['question'];
  tools: ParsedTranscript['tools'];
};

export type TerminalChatPrompt = TerminalChatPeek & BlockedPrompt;

const readPeekTranscript = async (
  adapter: TranscriptAdapter,
  root: string,
  selected: TranscriptCandidate,
  home: string,
) => {
  if (adapter.readSession) {
    return { parsed: await adapter.readSession(selected.id, home, PEEK_LIMIT), raw: '' };
  }

  const safe = await assertSafeTranscriptFile(root, selected.filePath).catch(() => undefined);

  if (!safe) return undefined;

  const initial = await readBoundedTail(safe.path).catch(() => undefined);

  if (!initial) return undefined;

  return { parsed: adapter.parse(initial.text, PEEK_LIMIT), raw: initial.text };
};

const peekTranscript = async (
  matcher: ReturnType<typeof createSessionMatcher>,
  currentHome: string,
  target: PeekPaneTarget,
): Promise<TerminalChatPeek | undefined> => {
  const harness = chatHarnessForProgram(target.program);

  if (!harness) return undefined;

  const adapter = ADAPTERS[harness];
  const root = adapter.rootDir(currentHome);

  const match = await matcher.resolve({
    paneKey: target.paneKey,
    adapter,
    cwd: target.cwd,
    home: currentHome,
    pid: target.pid,
    claim: false,
  });

  const info = chatHarnessInfo(harness);

  if (!match.selected) return { harness, name: info.name, tools: [] };

  const read = await readPeekTranscript(adapter, root, match.selected, currentHome);

  if (!read) return { harness, name: info.name, tools: [] };

  // The chat view reads the same enriched transcript, so both see the same prompt.
  const parsed = adapter.enrich
    ? await adapter.enrich(read.parsed, {
        sessionId: match.selected.id,
        raw: read.raw,
        home: currentHome,
        limit: PEEK_LIMIT,
        pid: target.pid,
      })
    : read.parsed;

  return {
    harness,
    name: info.name,
    ...(parsed.question ? { question: parsed.question } : {}),
    tools: parsed.tools,
  };
};

const CONFIRM_MS = 2000;
const CONFIRM_POLL_MS = 100;

const confirmCommand = async (
  { program, readScreen, write }: TypingTarget,
  steps: readonly TerminalChatKeyStep[],
  pause: Pause,
) => {
  const [typed] = steps;

  if (steps.length !== 2 || typed?.kind !== 'paste' || !program || !readScreen) return;

  const harness = chatHarnessForProgram(await program());
  const confirmation = harness ? ADAPTERS[harness].commandConfirmation : undefined;

  if (!confirmation?.command.test(typed.text.trim())) return;

  for (let waited = 0; waited < CONFIRM_MS; waited += CONFIRM_POLL_MS) {
    await pause(CONFIRM_POLL_MS);

    const screen = await Promise.resolve()
      .then(readScreen)
      .catch(() => undefined);

    if (screen !== undefined && confirmation.shown(screen)) {
      await write(encodeKeyStep({ kind: 'key', key: 'enter' }));

      return;
    }
  }
};

const sendQueuedNow = async (queued: QueuedPrompts, target: SendNowTarget, pause: Pause) => {
  const harness = chatHarnessForProgram(await target.program());
  const sendNow = harness ? ADAPTERS[harness].sendNow : undefined;

  if (!sendNow) return;

  const press = () =>
    serialize(`terminal-chat-typing:${target.paneKey}`, async () => {
      for (const [index, key] of sendNow.keys.entries()) {
        if (index > 0) await pause(GAP_AFTER_MS.key);

        await target.write(key);
      }
    });

  await queued.sendNow(target.paneKey, press, sendNow.onePerPress);
};

const inputOf = async ({ program, readScreen }: TypingTarget) => {
  const harness = program ? chatHarnessForProgram(await program()) : null;
  const adapter = harness ? ADAPTERS[harness] : undefined;
  const screenDraft = adapter?.screenDraft;

  if (!screenDraft || !readScreen) return {};

  const read = async <T>(from: (screen: string) => T) => {
    const screen = await readScreen();

    return screen === undefined ? undefined : from(screen);
  };

  return {
    draft: () => read(screenDraft),
    asking: async () =>
      Boolean(
        await read(
          (screen) => adapter.screenQuestion?.(screen) ?? adapter.screenApproval?.(screen),
        ),
      ),
  };
};

const typeIntoPane =
  (queued: QueuedPrompts, pause: Pause) =>
  (target: TypingTarget, steps: readonly TerminalChatKeyStep[], message?: TerminalChatSent) =>
    serialize(`terminal-chat-typing:${target.paneKey}`, async () => {
      const sending = message && queued.queue(target.paneKey, message);

      try {
        const input = message ? await inputOf(target) : {};

        await typeSteps({ write: target.write, ...input, taken: sending?.taken, pause }, steps);
        sending?.typed();

        if (!message) await confirmCommand(target, steps, pause);
      } catch (error) {
        sending?.withdraw();

        throw error;
      }
    });

export const createTerminalChatService = ({
  home = homeDirectory,
  openFiles,
  models,
  providerUsage,
  debounceMs = 100,
  pollMs = 1000,
  pause = (ms) => Bun.sleep(ms),
}: {
  home?: () => string;
  openFiles?: OpenFilesReader;
  models?: TerminalModelCatalogOptions;
  providerUsage?: ProviderUsageReader;
  debounceMs?: number;
  pollMs?: number;
  pause?: Pause;
} = {}) => {
  const matcher = createSessionMatcher({ openFiles });
  const modelCatalog = createTerminalModelCatalog(models);
  const imageLoader = createLocalImageLoader();
  const queued = createQueuedPrompts();

  const followPane = (
    target: FollowPaneTarget,
    onSnapshot: (snapshot: TerminalChatSnapshot) => void,
  ): (() => void) => {
    const harness = chatHarnessForProgram(target.program);

    if (!harness) {
      onSnapshot(unsupportedSnapshot(target.program, target.status?.()));

      return () => {};
    }

    return startPaneFollower({
      harness,
      adapter: ADAPTERS[harness],
      target,
      matcher,
      modelCatalog,
      imageLoader,
      queued,
      providerUsage,
      home,
      debounceMs,
      pollMs,
      onSnapshot,
    });
  };

  const peekPane = (target: PeekPaneTarget) => peekTranscript(matcher, home(), target);

  const peekPrompt = async (
    target: PeekPaneTarget & { readScreen: ScreenTextReader },
  ): Promise<TerminalChatPrompt | undefined> => {
    const peek = await peekPane(target);

    if (!peek) return undefined;

    const adapter = ADAPTERS[peek.harness];

    return { ...peek, ...(await readPrompt(target.paneKey, peek, adapter, target.readScreen)) };
  };

  const typeMessage = typeIntoPane(queued, pause);

  const sendNow = (target: SendNowTarget) => sendQueuedNow(queued, target, pause);

  return { followPane, peekPane, peekPrompt, typeMessage, sendNow };
};

export type TerminalChatService = ReturnType<typeof createTerminalChatService>;
