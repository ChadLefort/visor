import { dirname } from 'node:path';

import type { RexStatus } from '@visor/shared/rex';
import {
  chatHarnessForProgram,
  chatHarnessInfo,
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
import { piAdapter } from './adapters/pi';
import type { ParsedTranscript, TranscriptAdapter, TranscriptCandidate } from './adapters/types';
import { createLocalImageLoader, type LocalImageLoader } from './images';
import { createSessionMatcher, type OpenFilesReader } from './match';
import {
  createTerminalModelCatalog,
  type TerminalModelCatalog,
  type TerminalModelCatalogOptions,
} from './models';
import { clampMessageLimit, DEFAULT_MESSAGE_LIMIT } from './normalize';
import { assertSafeTranscriptFile, DEFAULT_MAX_BYTES, readBoundedTail, readRange } from './safe-fs';
import { watchTranscript } from './watcher';

const ADAPTERS: Record<TerminalChatHarness, TranscriptAdapter> = {
  claude: claudeAdapter,
  pi: piAdapter,
  codex: codexAdapter,
  antigravity: antigravityAdapter,
};

export type FollowPaneTarget = {
  paneKey: string;
  program: string;
  cwd?: string;
  pid?: number;
  status: () => RexStatus;
  subscribeStatus?: (cb: (status: RexStatus) => void) => () => void;
  sessionId?: string;
  limit?: number;
};

export type TerminalChatStreamQuery = {
  sessionId?: string;
  limit: number;
};

/** Parses and validates `?sessionId=` and `?limit=` query params for terminal chat SSE endpoints. */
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
    return { ok: true, query: { sessionId, limit: DEFAULT_MESSAGE_LIMIT } };

  const numeric = Number(rawLimit);

  if (!Number.isInteger(numeric) || numeric < 1)
    return { ok: false, error: 'Invalid terminal chat message limit.' };

  return {
    ok: true,
    query: { sessionId, limit: Math.min(Math.max(numeric, 10), 1000) },
  };
};

const toSessionList = (
  candidates: readonly TranscriptCandidate[],
  selectedId: string | undefined,
): TerminalChatSession[] =>
  candidates.map((candidate) => ({
    id: candidate.id,
    ...(candidate.title ? { title: candidate.title } : {}),
    updatedAt: new Date(candidate.updatedAt).toISOString(),
    active: candidate.id === selectedId,
  }));

const emptyTranscript = (): ParsedTranscript => ({
  messages: [],
  tools: [],
  hasEarlier: false,
});

const unsupportedSnapshot = (program: string, status: RexStatus): TerminalChatSnapshot => ({
  harness: null,
  mark: '',
  name: program,
  interrupt: 'ctrl-c',
  status,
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
  status: RexStatus;
  sessionId: string | null;
  parsed: ParsedTranscript;
  availableModels: TerminalChatModel[];
  candidates: TerminalChatSession[];
  state: TerminalChatState;
};

const buildSnapshot = (fields: SnapshotFields, revision: number): TerminalChatSnapshot => {
  const info = chatHarnessInfo(fields.harness);

  return {
    harness: fields.harness,
    mark: info.mark,
    name: info.name,
    interrupt: info.interrupt,
    status: fields.status,
    sessionId: fields.sessionId,
    ...(fields.parsed.model ? { model: fields.parsed.model } : {}),
    ...(fields.availableModels.length > 0 ? { availableModels: fields.availableModels } : {}),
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

type FollowerContext = {
  harness: TerminalChatHarness;
  adapter: TranscriptAdapter;
  target: FollowPaneTarget;
  matcher: ReturnType<typeof createSessionMatcher>;
  modelCatalog: TerminalModelCatalog;
  imageLoader: LocalImageLoader;
  home: () => string;
  debounceMs: number;
  pollMs: number;
  onSnapshot: (snapshot: TerminalChatSnapshot) => void;
};

const createEmitter = (onSnapshot: (snapshot: TerminalChatSnapshot) => void) => {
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
    updateStatus: (status: RexStatus) => {
      if (lastFields) emit({ ...lastFields, status });
    },
  };
};

type PaneRefreshState = {
  context: FollowerContext;
  limit: number;
  tail: TailState;
  emitter: ReturnType<typeof createEmitter>;
  isClosed: () => boolean;
  getStatus: () => RexStatus;
  rebindWatcher: (dir: string, filePath?: string) => void;
  scheduleRefresh: () => void;
};

const refreshPane = async ({
  context,
  limit,
  tail,
  emitter,
  isClosed,
  getStatus,
  rebindWatcher,
  scheduleRefresh,
}: PaneRefreshState) => {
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
  });

  if (isClosed()) return;

  const onModelsLoaded = () => {
    if (!isClosed()) scheduleRefresh();
  };

  if (!match.selected) {
    resetTail(tail);
    rebindWatcher(root);
    emitter.emit({
      harness: context.harness,
      status: getStatus(),
      sessionId: null,
      parsed: emptyTranscript(),
      availableModels: context.modelCatalog.peek(
        context.harness,
        currentHome,
        undefined,
        onModelsLoaded,
      ),
      candidates: [],
      state: 'waiting',
    });

    return;
  }

  rebindWatcher(dirname(match.selected.filePath), match.selected.filePath);

  const raw = await readTranscriptText(root, match.selected.filePath, tail);

  if (isClosed()) return;

  const parsed = context.adapter.parse(raw, limit);
  const messages = await context.imageLoader.attach(root, parsed.messages, parsed.pendingImages);

  if (isClosed()) return;

  emitter.emit({
    harness: context.harness,
    status: getStatus(),
    sessionId: match.selected.id,
    parsed: { ...parsed, messages },
    availableModels: context.modelCatalog.peek(
      context.harness,
      currentHome,
      parsed.model,
      onModelsLoaded,
    ),
    candidates: toSessionList(match.candidates, match.selected.id),
    state: match.state,
  });
};

const startPaneFollower = (context: FollowerContext) => {
  const { target, matcher, debounceMs, pollMs, onSnapshot } = context;
  const limit = clampMessageLimit(target.limit);
  const serial = createSerial();
  const tail: TailState = { offset: 0, raw: '' };
  const emitter = createEmitter(onSnapshot);

  let closed = false;
  let status = target.status();
  let watchedTarget = '';
  let activeWatcher: ReturnType<typeof watchTranscript> | undefined;

  const rebindWatcher = (dir: string, filePath?: string) => {
    const key = `${dir}\0${filePath ?? ''}`;

    if (key === watchedTarget) return;

    watchedTarget = key;
    activeWatcher?.close();
    activeWatcher = watchTranscript({
      dir,
      filePath,
      debounceMs,
      pollMs,
      onChange: () => void refresh(),
    });
  };

  const refresh = () =>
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
      }),
    );

  const stopStatus = target.subscribeStatus?.((nextStatus) => {
    status = nextStatus;

    if (!closed) emitter.updateStatus(status);
  });

  void refresh();

  return () => {
    closed = true;
    stopStatus?.();
    activeWatcher?.close();
    matcher.release(target.paneKey);
  };
};

export const createTerminalChatService = ({
  home = homeDirectory,
  openFiles,
  models,
  debounceMs = 100,
  pollMs = 1000,
}: {
  home?: () => string;
  openFiles?: OpenFilesReader;
  models?: TerminalModelCatalogOptions;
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
      onSnapshot(unsupportedSnapshot(target.program, target.status()));

      return () => {};
    }

    return startPaneFollower({
      harness,
      adapter: ADAPTERS[harness],
      target,
      matcher,
      modelCatalog,
      imageLoader,
      home,
      debounceMs,
      pollMs,
      onSnapshot,
    });
  };

  return { followPane };
};

export type TerminalChatService = ReturnType<typeof createTerminalChatService>;
