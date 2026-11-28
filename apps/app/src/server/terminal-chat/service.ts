import { dirname } from 'node:path';

import { getLogger } from '@logtape/logtape';
import type { ContextSnapshot } from '@visor/shared/conversation';
import { parseModelReferenceParts } from '@visor/shared/models/model-preferences';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import type { RexStatus } from '@visor/shared/rex';
import {
  chatHarnessForProgram,
  chatHarnessInfo,
  TERMINAL_CHAT_LIMITS,
  type TerminalChatHarness,
  type TerminalChatModel,
  type TerminalChatSession,
  TerminalChatSessionIdSchema,
  type TerminalChatSnapshot,
  type TerminalChatState,
} from '@visor/shared/terminal-chat';

import { homeDirectory } from '@/server/runtime/home';
import { createSerial } from '@/server/runtime/serialize';

import { antigravityAdapter } from './adapters/antigravity';
import { claudeAdapter } from './adapters/claude';
import { codexAdapter } from './adapters/codex';
import { opencodeAdapter } from './adapters/opencode';
import { piAdapter } from './adapters/pi';
import type { ParsedTranscript, TranscriptAdapter, TranscriptCandidate } from './adapters/types';
import { createLocalImageLoader, type LocalImageLoader } from './images';
import { createSessionMatcher, type OpenFilesReader, type ScreenTextReader } from './match';
import {
  createTerminalModelCatalog,
  type TerminalModelCatalog,
  type TerminalModelCatalogOptions,
} from './models';
import { clampMessageLimit } from './normalize';
import { readPromptId } from './prompt';
import { assertSafeTranscriptFile, DEFAULT_MAX_BYTES, readBoundedTail, readRange } from './safe-fs';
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

export type FollowPaneTarget = {
  paneKey: string;
  program: string;
  cwd?: string;
  pid?: number;
  /** Rex says what its agents are doing; a Visor shell can't, so it passes none. */
  status?: () => RexStatus;
  subscribeStatus?: (cb: (status: RexStatus) => void) => () => void;
  readScreen?: ScreenTextReader;
  sessionId?: string;
  limit?: number;
};

export type TerminalChatStreamQuery = {
  sessionId?: string;
  limit: number;
};

export const parseChatStreamQuery = (
  url: string,
): { ok: true; query: TerminalChatStreamQuery } | { ok: false; error: string } => {
  const params = new URL(url).searchParams;
  const rawSession = params.get('sessionId');
  const rawLimit = params.get('limit');
  let sessionId: string | undefined;

  if (rawSession !== null && rawSession !== '') {
    const parsed = TerminalChatSessionIdSchema.safeParse(rawSession);

    if (!parsed.success) return { ok: false, error: 'Invalid terminal chat session id.' };

    sessionId = parsed.data;
  }

  if (rawLimit === null || rawLimit === '')
    return { ok: true, query: { sessionId, limit: TERMINAL_CHAT_LIMITS.default } };

  const numeric = Number(rawLimit);

  if (!Number.isInteger(numeric) || numeric < TERMINAL_CHAT_LIMITS.min)
    return { ok: false, error: 'Invalid terminal chat message limit.' };

  return {
    ok: true,
    query: {
      sessionId,
      limit: Math.min(Math.max(numeric, TERMINAL_CHAT_LIMITS.streamMin), TERMINAL_CHAT_LIMITS.max),
    },
  };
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
  messages: [],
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
};

const resetTail = (tail: TailState) => {
  tail.filePath = undefined;
  tail.offset = 0;
  tail.raw = '';
};

const readTranscriptText = async (root: string, filePath: string, tail: TailState) => {
  const safe = await assertSafeTranscriptFile(root, filePath).catch(() => undefined);

  if (!safe) return '';

  if (tail.filePath !== safe.path) {
    const initial = await readBoundedTail(safe.path);

    tail.filePath = safe.path;
    tail.offset = initial.offset;
    tail.raw = initial.text;

    return tail.raw;
  }

  const next = await readRange(safe.path, tail.offset);

  if (next.reset || tail.raw.length + next.text.length > DEFAULT_MAX_BYTES) {
    const initial = await readBoundedTail(safe.path);

    tail.offset = initial.offset;
    tail.raw = initial.text;

    return tail.raw;
  }

  tail.offset = next.offset;
  tail.raw += next.text;

  return tail.raw;
};

type SnapshotFields = {
  harness: TerminalChatHarness;
  status?: RexStatus;
  promptId?: string;
  error?: string;
  sessionId: string | null;
  parsed: ParsedTranscript;
  availableModels: TerminalChatModel[];
  context?: ContextSnapshot;
  providerUsage?: ProviderUsageSnapshot;
  candidates: TerminalChatSession[];
  state: TerminalChatState;
};

const defaultContextWindow = (harness: TerminalChatHarness, model?: string): number | null => {
  const lower = (model ?? '').toLowerCase();

  if (lower.includes('[1m]') || lower.includes('gemini') || harness === 'antigravity')
    return 1_000_000;

  if (lower.includes('claude')) return 200_000;

  if (
    lower.includes('gpt-5') ||
    lower.includes('gpt-6') ||
    lower.includes('codex') ||
    harness === 'codex'
  )
    return 272_000;

  if (lower.includes('o3') || lower.includes('o4') || lower.includes('gpt-4')) return 200_000;

  return null;
};

const buildContext = (
  harness: TerminalChatHarness,
  parsed: ParsedTranscript,
): ContextSnapshot | undefined => {
  const windowSize = parsed.contextWindow ?? defaultContextWindow(harness, parsed.model);

  if (parsed.contextTokens === undefined && windowSize === null) return undefined;

  return {
    tokens: parsed.contextTokens ?? null,
    window: windowSize,
    estimated: false,
  };
};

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
    ...(fields.parsed.model ? { model: fields.parsed.model } : {}),
    ...(fields.availableModels.length > 0 ? { availableModels: fields.availableModels } : {}),
    ...(fields.context ? { context: fields.context } : {}),
    ...(fields.providerUsage ? { providerUsage: fields.providerUsage } : {}),
    ...(fields.parsed.thinking ? { thinking: fields.parsed.thinking } : {}),
    ...(fields.parsed.question ? { question: fields.parsed.question } : {}),
    messages: fields.parsed.messages,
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
          parsed: emptyTranscript(),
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

// The id of what a blocked pane asks, as respond reads it, and any question only its screen shows.
const blockedPrompt = async (
  state: PaneRefreshState,
  parsed: Pick<ParsedTranscript, 'question' | 'tools'>,
) => {
  if (state.getStatus() !== 'blocked') return {};

  const { target, adapter } = state.context;
  let screen: Promise<string | undefined> | undefined;

  const readScreen = () =>
    (screen ??= Promise.resolve()
      .then(() => target.readScreen?.())
      .catch(() => undefined));

  const { promptId } = await readPromptId(target.paneKey, parsed, readScreen);

  const question =
    adapter.screenQuestion && !parsed.question
      ? adapter.screenQuestion((await readScreen()) ?? '')
      : undefined;

  return { promptId, question };
};

const withScreenQuestion = <T extends ParsedTranscript>(
  state: PaneRefreshState,
  parsed: T,
  question: ParsedTranscript['question'],
): T => {
  state.followScreen(Boolean(question));

  return question ? { ...parsed, question } : parsed;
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
  /** Keeps reading a blocked pane's screen once it shows a question: nothing else says when it moves on. */
  followScreen: (asked: boolean) => void;
};

const providerOf = (model?: string) => parseModelReferenceParts(model)?.provider;

// Where each harness's account usage is filed.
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
  const base = emptyTranscript();

  const enriched = context.adapter.enrich
    ? await context.adapter.enrich(base, { sessionId: null, raw: '', home: currentHome, limit })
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
    promptId: prompt.promptId,
    sessionId: null,
    parsed: withScreenQuestion(state, model ? { ...enriched, model } : enriched, prompt.question),
    availableModels,
    providerUsage,
    candidates: toSessionList(candidates),
    state: 'waiting',
  });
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
  const { context, limit, tail, emitter, isClosed, getStatus, rebindWatcher } = state;
  const extraPaths = context.adapter.extraWatchPaths?.(selected.id, currentHome) ?? [];

  rebindWatcher(dirname(selected.filePath), selected.filePath, extraPaths);

  let raw = '';
  let base: ParsedTranscript;

  if (context.adapter.readSession) {
    resetTail(tail);
    base = await context.adapter.readSession(selected.id, currentHome, limit);
  } else {
    raw = await readTranscriptText(root, selected.filePath, tail);

    if (isClosed()) return;

    base = context.adapter.parse(raw, limit);
  }

  if (isClosed()) return;

  const enriched = context.adapter.enrich
    ? await context.adapter.enrich(base, {
        sessionId: selected.id,
        raw,
        home: currentHome,
        limit,
      })
    : base;

  if (isClosed()) return;

  const messages = await context.imageLoader.attach(
    root,
    enriched.messages,
    enriched.pendingImages,
  );

  if (isClosed()) return;

  const { availableModels, model, providerUsage } = resolveModelsAndUsage(
    context,
    currentHome,
    enriched.model,
    onModelsLoaded,
  );

  const parsed = model ? { ...enriched, model, messages } : { ...enriched, messages };
  const prompt = await blockedPrompt(state, parsed);

  if (isClosed()) return;

  emitter.emit({
    harness: context.harness,
    status: getStatus(),
    promptId: prompt.promptId,
    sessionId: selected.id,
    parsed: withScreenQuestion(state, parsed, prompt.question),
    availableModels,
    context: buildContext(context.harness, parsed),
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

const startPaneFollower = (context: FollowerContext) => {
  const { target, matcher, debounceMs, pollMs, onSnapshot } = context;
  const limit = clampMessageLimit(target.limit);
  const serial = createSerial();
  const tail: TailState = { offset: 0, raw: '' };
  const emitter = createEmitter(context.harness, onSnapshot);

  let closed = false;
  let status = target.status?.();
  let watchedTarget = '';
  let activeWatcher: ReturnType<typeof watchTranscript> | undefined;
  let reread: ReturnType<typeof setTimeout> | undefined;
  let screenAsked = false;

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
        followScreen: (asked) => {
          screenAsked = (screenAsked || asked) && status === 'blocked';

          if (!screenAsked) return;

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

  const stopStatus = target.subscribeStatus?.((nextStatus) => {
    status = nextStatus;

    // A blocked pane's prompt id comes from its transcript or screen, so the status alone won't do.
    if (!closed) void refresh();
  });

  matcher.retain(target.paneKey);
  void refresh();

  return () => {
    closed = true;
    clearTimeout(reread);
    stopStatus?.();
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

// What a pane's agent last asked or wants to run, without holding its session as a viewer does.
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

  let parsed: ParsedTranscript;
  let raw = '';

  if (adapter.readSession) {
    parsed = await adapter.readSession(match.selected.id, currentHome, PEEK_LIMIT);
  } else {
    const safe = await assertSafeTranscriptFile(root, match.selected.filePath).catch(
      () => undefined,
    );

    if (!safe) return { harness, name: info.name, tools: [] };

    const initial = await readBoundedTail(safe.path).catch(() => undefined);

    if (!initial) return { harness, name: info.name, tools: [] };

    raw = initial.text;
    parsed = adapter.parse(raw, PEEK_LIMIT);
  }

  // The chat view reads the same enriched transcript, so both see the same prompt.
  if (adapter.enrich)
    parsed = await adapter.enrich(parsed, {
      sessionId: match.selected.id,
      raw,
      home: currentHome,
      limit: PEEK_LIMIT,
    });

  return {
    harness,
    name: info.name,
    ...(parsed.question ? { question: parsed.question } : {}),
    tools: parsed.tools,
  };
};

export const createTerminalChatService = ({
  home = homeDirectory,
  openFiles,
  models,
  providerUsage,
  debounceMs = 100,
  pollMs = 1000,
}: {
  home?: () => string;
  openFiles?: OpenFilesReader;
  models?: TerminalModelCatalogOptions;
  providerUsage?: ProviderUsageReader;
  debounceMs?: number;
  pollMs?: number;
} = {}) => {
  const matcher = createSessionMatcher({ openFiles });
  const modelCatalog = createTerminalModelCatalog(models);
  const imageLoader = createLocalImageLoader();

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
      providerUsage,
      home,
      debounceMs,
      pollMs,
      onSnapshot,
    });
  };

  const peekPane = (target: PeekPaneTarget) => peekTranscript(matcher, home(), target);

  return { followPane, peekPane };
};

export type TerminalChatService = ReturnType<typeof createTerminalChatService>;
