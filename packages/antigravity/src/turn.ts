import { existsSync, mkdirSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
  ToolCallContent,
} from '@agentclientprotocol/sdk/unstable';
import { getLogger } from '@logtape/logtape';
import { JsonObjectSchema } from '@visor/shared/wire';
import type {
  AntigravityAcpConnection,
  AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { sessionModes } from 'pi-antigravity-acp-provider/src/acp/session-state.ts';
import type { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import type { ConnectionHandlers, LiveSession, LiveSessions } from './live';

const logger = getLogger(['visor', 'antigravity']);

type ToolEvent = {
  type: 'tool';
  id: string;
  title: string;
  kind?: string;
  status?: string;
  output?: string;
  path?: string;
  input?: Record<string, unknown>;
  edits?: { before: string; after: string }[];
};

export type TurnEvent =
  | { type: 'text'; delta: string }
  | ToolEvent
  | { type: 'plan'; entries: { content: string; status: string }[] };

export type ToolRequest = Pick<ToolEvent, 'id' | 'title' | 'kind' | 'path' | 'input'>;

export type TurnLimits = {
  note: string;
  refusal: (call: ToolRequest) => string | undefined;
};

export type PermissionQuestion = {
  title: string;
  options: { id: string; label: string }[];
};

export type TurnRequest = {
  chat: string;
  sessionKey: string;
  cwd: string;
  message: string;
  model: string;
  history: { before: string; after: string };
  images?: { mimeType: string; data: string }[];
  kept?: () => Promise<string>;
  mcp?: () => McpServer | undefined;
  limits?: TurnLimits;
};

export type TurnHandlers = {
  onEvent: (event: TurnEvent) => void;
  ask: (question: PermissionQuestion, signal: AbortSignal) => Promise<string | undefined>;
  onPrompt?: () => Promise<void>;
};

export type TurnConnect = (options: AntigravityConnectionOptions) => AntigravityAcpConnection;

const YOLO = 'yolo';

// oxlint-disable-next-line visor/comments
// agy 1.5.2's `default` mode asks before it runs its own commands and edits.
const ASKING = 'default';

const NO_ASKING =
  "Antigravity offers no mode that asks before it runs its own tools, so it can't work in a chat that limits them.";

const LEFT_ASKING =
  'Antigravity left the mode that asks before it runs its own tools, so Visor stopped the turn.';

// oxlint-disable-next-line visor/comments
// ACP's tool kinds that only look; `think` runs nothing.
const READS = new Set(['read', 'search', 'think', 'fetch']);

// oxlint-disable-next-line visor/comments
// agy 1.5.2 writes skills/system/run-workflow/SKILL.md into a session's directory.
const STRAY_SKILLS = ['skills', 'system', 'run-workflow'];

export const WORK_DIRECTORY = join(tmpdir(), 'visor-antigravity');

export const ensureWorkDirectory = () => {
  mkdirSync(WORK_DIRECTORY, { recursive: true, mode: 0o700 });

  return WORK_DIRECTORY;
};

const strayPaths = (cwd: string) => ({
  file: join(cwd, ...STRAY_SKILLS, 'SKILL.md'),
  folders: STRAY_SKILLS.map((_, index) => join(cwd, ...STRAY_SKILLS.slice(0, index + 1))).reverse(),
});

const strayCleanup = (cwd: string) => {
  const { file, folders: directories } = strayPaths(cwd);

  if (existsSync(file)) return () => undefined;

  const made = directories.filter((directory) => !existsSync(directory));

  return () => {
    rmSync(file, { force: true });

    for (const directory of made) {
      try {
        rmdirSync(directory);
      } catch {
        // oxlint-disable-next-line visor/comments
        // Something else is in it now, so it and the directories above it stay.

        return;
      }
    }
  };
};

const KEPT_HEADING =
  'The earlier conversation, which this new session continues. It is background; answer the message after the line.';

// oxlint-disable-next-line visor/comments
// agy runs a message that starts with `/` as its own command, like `/compact`.
const promptText = (message: string, kept?: string, limits?: TurnLimits) =>
  [
    message.startsWith('/') ? undefined : limits?.note,
    kept && `${KEPT_HEADING}\n\n${kept}\n\n---`,
    message,
  ]
    .filter(Boolean)
    .join('\n\n');

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const toolOutput = (content: ToolCallContent[] | null | undefined) =>
  content
    ?.flatMap((item) =>
      item.type === 'content' && item.content.type === 'text' ? [item.content.text] : [],
    )
    .join('\n');

const toolEdits = (content: unknown) =>
  Array.isArray(content)
    ? content.flatMap((item: { type?: string; oldText?: string | null; newText?: string }) =>
        item?.type === 'diff' ? [{ before: item.oldText ?? '', after: text(item.newText) }] : [],
      )
    : [];

const toolEvent = (update: RequestPermissionRequest['toolCall']): ToolEvent => {
  const output = toolOutput(update.content);
  const edits = toolEdits(update.content);
  const path = update.locations?.[0]?.path;
  const input = JsonObjectSchema.safeParse(update.rawInput);

  return {
    type: 'tool',
    id: update.toolCallId,
    title: text(update.title),
    ...(update.kind ? { kind: update.kind } : {}),
    ...(update.status ? { status: update.status } : {}),
    ...(output ? { output } : {}),
    ...(path ? { path } : {}),
    ...(input.success ? { input: input.data } : {}),
    ...(edits.length ? { edits } : {}),
  };
};

const eventsOf = ({ update }: SessionNotification): TurnEvent[] => {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
      return update.content.type === 'text' ? [{ type: 'text', delta: update.content.text }] : [];
    case 'tool_call':
    case 'tool_call_update':
      return [toolEvent(update)];
    case 'plan':
      return [
        {
          type: 'plan',
          entries: update.entries.map(({ content, status }) => ({ content, status })),
        },
      ];
    default:
      return [];
  }
};

const openSession = async (
  connection: AntigravityAcpConnection,
  request: TurnRequest,
  store: AcpSessionStore,
  signal: AbortSignal,
) => {
  const initialize = await connection.initialize(signal);

  const mcp = initialize.agentCapabilities?.mcpCapabilities?.http ? request.mcp?.() : undefined;
  const mcpServers = mcp ? [mcp] : [];

  const saved = store.get(request.sessionKey);

  const continues =
    saved?.cwd === request.cwd && saved.historyFingerprint === request.history.before;

  let sessionId: string | undefined;

  if (saved && continues) {
    const resume = initialize.agentCapabilities?.sessionCapabilities?.resume
      ? () => connection.resumeSession(saved.acpSessionId, request.cwd, mcpServers, signal)
      : () => connection.loadSession(saved.acpSessionId, request.cwd, mcpServers, signal);

    // agy may have expired the saved session.
    sessionId = await resume().then(
      () => saved.acpSessionId,
      () => undefined,
    );
  }

  const resumed = sessionId !== undefined;

  sessionId ??= (await connection.newSession(request.cwd, signal, mcpServers)).sessionId;

  return { sessionId, replaced: Boolean(saved) && !resumed, mcp };
};

type PermissionOptions = RequestPermissionRequest['options'];

const pick = (options: PermissionOptions, kinds: readonly string[]) =>
  options.find(({ kind }) => kinds.includes(kind))?.optionId;

const selected = (optionId: string | undefined): RequestPermissionResponse =>
  optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } };

const refusalOf = (limits: TurnLimits, call: ToolRequest) => {
  if (call.kind && READS.has(call.kind)) return undefined;

  if (call.kind === 'switch_mode') return 'Visor keeps Antigravity in the mode it set.';

  return limits.refusal(call);
};

const createLimiter = (
  limits: TurnLimits,
  chat: string,
  halt: (reason: string) => void,
  onEvent: TurnHandlers['onEvent'],
) => {
  const calls = new Map<string, ToolRequest>();
  const asked = new Set<string>();

  // oxlint-disable-next-line visor/comments
  // Antigravity names a call's kind and input as it starts it, and may later ask about it by id.
  const known = (event: ToolEvent): ToolRequest => {
    const before = calls.get(event.id);
    const kind = event.kind ?? before?.kind;
    const path = event.path ?? before?.path;
    const input = event.input ?? before?.input;

    const call: ToolRequest = {
      id: event.id,
      title: event.title || before?.title || '',
      ...(kind ? { kind } : {}),
      ...(path ? { path } : {}),
      ...(input ? { input } : {}),
    };

    calls.set(event.id, call);

    return call;
  };

  return {
    seen: (event: ToolEvent) => {
      const call = known(event);

      if (event.status !== 'completed' || asked.has(call.id)) return;

      const refusal = refusalOf(limits, call);

      if (refusal) {
        halt(
          `Antigravity ran its ${call.kind ?? 'own'} tool without asking, which this chat doesn't allow: ${refusal} Visor stopped the turn.`,
        );
      }
    },
    mode: (mode: string) => {
      if (mode !== ASKING) halt(LEFT_ASKING);
    },
    answer: ({ toolCall, options }: RequestPermissionRequest) => {
      const call = known(toolEvent(toolCall));
      const allow = pick(options, ['allow_once']);

      const refusal =
        refusalOf(limits, call) ??
        (allow ? undefined : 'Antigravity offered no one-time approval.');

      asked.add(call.id);

      if (!refusal) return selected(allow);

      logger.info('Visor refused Antigravity {kind} in chat {chat}: {refusal}', {
        chat,
        kind: call.kind ?? 'tool',
        refusal,
      });
      onEvent({ type: 'tool', id: call.id, title: call.title, status: 'failed', output: refusal });

      return selected(pick(options, ['reject_once', 'reject_always']));
    },
  };
};

type Limiter = ReturnType<typeof createLimiter>;

const connectionHandlers = (
  handlers: TurnHandlers,
  signal: AbortSignal,
  limiter?: Limiter,
): ConnectionHandlers => ({
  onUpdate: (notification) => {
    const { update } = notification;

    if (limiter && update.sessionUpdate === 'current_mode_update') {
      limiter.mode(update.currentModeId);
    }

    for (const event of eventsOf(notification)) {
      if (limiter && event.type === 'tool') limiter.seen(event);

      handlers.onEvent(event);
    }
  },
  onPermission: async (request: RequestPermissionRequest): Promise<RequestPermissionResponse> => {
    if (limiter) return limiter.answer(request);

    const { toolCall, options } = request;

    const choice = await handlers.ask(
      {
        title: toolCall.title ?? 'Antigravity asks',
        options: options.map(({ optionId, name }) => ({ id: optionId, label: name })),
      },
      signal,
    );

    // Returning `cancelled` aborts the whole turn; prefer agy's reject option when the user declines.
    return selected(choice ?? pick(options, ['reject_once', 'reject_always']));
  },
});

const holdMode = async (
  connection: AntigravityAcpConnection,
  sessionId: string,
  limited: boolean,
  signal: AbortSignal,
) => {
  const wanted = limited ? ASKING : YOLO;
  const modes = sessionModes(connection.getSessionState(sessionId));

  if (!modes?.availableModes.some(({ id }) => id === wanted)) {
    if (limited) throw new Error(NO_ASKING);

    return;
  }

  if (modes.currentModeId !== wanted) await connection.setMode(sessionId, wanted, signal);
};

const openLive = async (
  request: TurnRequest,
  turn: ConnectionHandlers,
  signal: AbortSignal,
  { store, connect }: { store: AcpSessionStore; connect: TurnConnect },
  generation: string,
) => {
  const handlers = { current: turn };

  const connection = connect({
    cwd: request.cwd,
    handlers: {
      onUpdate: (notification) => handlers.current.onUpdate(notification),
      onPermission: (permission) => handlers.current.onPermission(permission),
    },
  });

  try {
    const { sessionId, replaced, mcp } = await openSession(connection, request, store, signal);

    const session: LiveSession = {
      connection,
      sessionId,
      cwd: request.cwd,
      generation,
      fingerprint: request.history.before,
      handlers,
      ...(mcp ? { mcp } : {}),
    };

    return { session, replaced };
  } catch (error) {
    await connection.close();

    throw error;
  }
};

const createHalt = (chat: string, signal: AbortSignal) => {
  const controller = new AbortController();
  let reason: string | undefined;

  return {
    signal: AbortSignal.any([signal, controller.signal]),
    stop: (why: string) => {
      if (reason) return;

      reason = why;
      logger.warning('Visor stopped Antigravity in chat {chat}: {reason}', { chat, reason });
      controller.abort();
    },
    failure: (cause?: unknown) => (reason ? new Error(reason, { cause }) : undefined),
  };
};

const promptOf = async (request: TurnRequest, replaced: boolean) => [
  ...(request.images ?? []).map(({ mimeType, data }) => ({
    type: 'image' as const,
    mimeType,
    data,
  })),
  {
    type: 'text' as const,
    text: promptText(
      request.message,
      replaced ? await request.kept?.() : undefined,
      request.limits,
    ),
  },
];

export const runTurn = async (
  request: TurnRequest,
  handlers: TurnHandlers,
  signal: AbortSignal,
  { store, connect, live }: { store: AcpSessionStore; connect: TurnConnect; live: LiveSessions },
) => {
  const halt = createHalt(request.chat, signal);
  const turnSignal = halt.signal;

  const limiter =
    request.limits && createLimiter(request.limits, request.chat, halt.stop, handlers.onEvent);

  const turn = connectionHandlers(handlers, signal, limiter);
  const generation = live.generation(request.chat);
  let session = live.take(request.chat);

  if (session && (session.cwd !== request.cwd || session.fingerprint !== request.history.before)) {
    await live.drop(request.chat, session);
    session = undefined;
  }

  const removeStray = strayCleanup(request.cwd);
  let replaced = false;
  let kept = false;

  try {
    if (session) session.handlers.current = turn;
    else {
      const opened = await openLive(request, turn, turnSignal, { store, connect }, generation);

      session = opened.session;
      replaced = opened.replaced;
      live.begin(request.chat, session);
    }

    await holdMode(session.connection, session.sessionId, Boolean(request.limits), turnSignal);

    if (session.model !== request.model) {
      await session.connection.setModel(session.sessionId, request.model, turnSignal);
      session.model = request.model;
    }

    // Save before prompting so a stopped or failed turn still resumes its session next time.
    store.save({
      piSessionId: request.sessionKey,
      acpSessionId: session.sessionId,
      acpModelId: request.model,
      cwd: request.cwd,
      messageCount: 0,
      historyFingerprint: request.history.after,
      lastActive: Date.now(),
    });

    await handlers.onPrompt?.();

    const prompted = session.connection.prompt(
      { sessionId: session.sessionId, prompt: await promptOf(request, replaced) },
      turnSignal,
    );

    const response = await prompted.catch((error: unknown) => {
      throw halt.failure(error) ?? error;
    });

    const failure = halt.failure();

    if (failure) throw failure;

    if (!turnSignal.aborted) {
      session.fingerprint = request.history.after;
      await live.keep(request.chat, session);
      kept = true;
    }

    return { stopReason: response.stopReason };
  } finally {
    if (!kept && session) await live.drop(request.chat, session);

    removeStray();
  }
};
