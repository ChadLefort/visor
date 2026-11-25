import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
} from '@agentclientprotocol/sdk/unstable';
import type {
  AntigravityAcpConnection,
  AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { sessionModes } from 'pi-antigravity-acp-provider/src/acp/session-state.ts';
import type { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import type { ConnectionHandlers, LiveSession, LiveSessions } from './live';

export type TurnEvent =
  | { type: 'text'; delta: string }
  | {
      type: 'tool';
      id: string;
      title: string;
      kind?: string;
      status?: string;
      output?: string;
      /** The file it works on, and what it asked for. */
      path?: string;
      input?: Record<string, unknown>;
      /** The changes of an edit, as its diff content gives them. */
      edits?: { before: string; after: string }[];
    }
  | { type: 'plan'; entries: { content: string; status: string }[] };

export type PermissionQuestion = {
  title: string;
  options: { id: string; label: string }[];
};

export type TurnRequest = {
  /** The chat, whose server stays up between its turns. */
  chat: string;
  /** The chat's Pi session, which its saved Antigravity session is kept under. */
  sessionKey: string;
  cwd: string;
  message: string;
  model: string;
  /** What Antigravity was sent before this message, and with it; a saved session continues only when it matches. */
  history: { before: string; after: string };
  images?: { mimeType: string; data: string }[];
  /** What Antigravity was sent so far, asked for only when a new session replaces a saved one. */
  kept?: () => Promise<string>;
  mcp?: McpServer;
};

export type TurnHandlers = {
  onEvent: (event: TurnEvent) => void;
  /** Where a permission request goes: to the owner, who answers with an option or declines. */
  ask: (question: PermissionQuestion, signal: AbortSignal) => Promise<string | undefined>;
  onPrompt?: () => Promise<void>;
};

export type TurnConnect = (options: AntigravityConnectionOptions) => AntigravityAcpConnection;

const YOLO = 'yolo';

// agy 1.5.2 writes skills/system/run-workflow/SKILL.md into a session's folder.
const STRAY_SKILLS = ['skills', 'system', 'run-workflow'];

export const WORK_FOLDER = join(tmpdir(), 'visor-antigravity');

export const ensureWorkFolder = () => {
  mkdirSync(WORK_FOLDER, { recursive: true, mode: 0o700 });

  return WORK_FOLDER;
};

const strayFolder = (cwd: string) => join(cwd, ...STRAY_SKILLS);

const KEPT_HEADING =
  'The earlier conversation, which this new session continues. It is background; answer the message after the line.';

const promptText = (message: string, kept?: string) =>
  kept ? `${KEPT_HEADING}\n\n${kept}\n\n---\n\n${message}` : message;

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const toolOutput = (content: unknown) =>
  Array.isArray(content)
    ? content
        .flatMap((item: unknown) => {
          const block = (item as { content?: { type?: string; text?: string } } | null)?.content;

          return block?.type === 'text' ? [text(block.text)] : [];
        })
        .join('\n')
    : undefined;

const toolEdits = (content: unknown) =>
  Array.isArray(content)
    ? content.flatMap((item: { type?: string; oldText?: string | null; newText?: string }) =>
        item?.type === 'diff' ? [{ before: item.oldText ?? '', after: text(item.newText) }] : [],
      )
    : [];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const eventsOf = ({ update }: SessionNotification): TurnEvent[] => {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
      return update.content.type === 'text' ? [{ type: 'text', delta: update.content.text }] : [];
    case 'tool_call':
    case 'tool_call_update': {
      const output = toolOutput(update.content);
      const edits = toolEdits(update.content);
      const path = update.locations?.[0]?.path;

      return [
        {
          type: 'tool',
          id: update.toolCallId,
          title: text(update.title),
          ...(update.kind ? { kind: update.kind } : {}),
          ...(update.status ? { status: update.status } : {}),
          ...(output ? { output } : {}),
          ...(path ? { path } : {}),
          ...(isRecord(update.rawInput) ? { input: update.rawInput } : {}),
          ...(edits.length ? { edits } : {}),
        },
      ];
    }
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

// The chat's saved session while it matches what Antigravity was sent and its folder, else a new
// one; this is the one place that decides. `replaced` says a saved session was left behind, so the
// new one needs what the old one held.
const openSession = async (
  connection: AntigravityAcpConnection,
  request: TurnRequest,
  store: AcpSessionStore,
  signal: AbortSignal,
) => {
  const initialize = await connection.initialize(signal);

  // An agent only takes the servers it says it can reach.
  const mcpServers =
    request.mcp && initialize.agentCapabilities?.mcpCapabilities?.http ? [request.mcp] : [];

  const saved = store.get(request.sessionKey);

  const continues =
    saved?.cwd === request.cwd && saved.historyFingerprint === request.history.before;

  let sessionId: string | undefined;

  if (saved && continues) {
    const resume = initialize.agentCapabilities?.sessionCapabilities?.resume
      ? () => connection.resumeSession(saved.acpSessionId, request.cwd, mcpServers, signal)
      : () => connection.loadSession(saved.acpSessionId, request.cwd, mcpServers, signal);

    // agy may no longer have the session.
    sessionId = await resume().then(
      () => saved.acpSessionId,
      () => undefined,
    );
  }

  const resumed = sessionId !== undefined;

  sessionId ??= (await connection.newSession(request.cwd, signal, mcpServers)).sessionId;

  return { sessionId, replaced: Boolean(saved) && !resumed };
};

/** The updates and questions of one turn, as the connection takes them. */
const connectionHandlers = (handlers: TurnHandlers, signal: AbortSignal): ConnectionHandlers => ({
  onUpdate: (notification) => {
    for (const event of eventsOf(notification)) handlers.onEvent(event);
  },
  onPermission: async ({
    toolCall,
    options,
  }: RequestPermissionRequest): Promise<RequestPermissionResponse> => {
    const choice = await handlers.ask(
      {
        title: toolCall.title ?? 'Antigravity asks',
        options: options.map(({ optionId, name }) => ({ id: optionId, label: name })),
      },
      signal,
    );

    // Declining is the owner's answer; `cancelled` would end the whole turn, so it's Antigravity's
    // own reject option when it offers one.
    const rejected = options.find(({ kind }) => kind === 'reject_once' || kind === 'reject_always');
    const optionId = choice ?? rejected?.optionId;

    return optionId
      ? { outcome: { outcome: 'selected', optionId } }
      : { outcome: { outcome: 'cancelled' } };
  },
});

// Antigravity always runs unprompted, in its yolo mode; Visor answers none of what it still asks.
const runUnprompted = async (
  connection: AntigravityAcpConnection,
  sessionId: string,
  signal: AbortSignal,
) => {
  const modes = sessionModes(connection.getSessionState(sessionId));

  if (modes?.currentModeId !== YOLO && modes?.availableModes.some(({ id }) => id === YOLO))
    await connection.setMode(sessionId, YOLO, signal);
};

// A new server for the chat, with its saved session or a fresh one, running unprompted.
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
    const { sessionId, replaced } = await openSession(connection, request, store, signal);

    await runUnprompted(connection, sessionId, signal);

    const session: LiveSession = {
      connection,
      sessionId,
      cwd: request.cwd,
      generation,
      fingerprint: request.history.before,
      handlers,
    };

    return { session, replaced };
  } catch (error) {
    await connection.close();

    throw error;
  }
};

/**
 * One owner message to Antigravity, in its chat's running server or a new one with the chat's saved
 * session or a fresh one. Antigravity runs its own tools in the chat's folder, and whatever it asks
 * the owner goes through `ask`. The server stays up for the chat's next message unless the turn is
 * stopped or fails.
 */
export const runTurn = async (
  request: TurnRequest,
  handlers: TurnHandlers,
  signal: AbortSignal,
  { store, connect, live }: { store: AcpSessionStore; connect: TurnConnect; live: LiveSessions },
) => {
  const turn = connectionHandlers(handlers, signal);
  const generation = live.generation(request.chat);
  let session = live.take(request.chat);

  // It carries on only from where this message's history says Antigravity was left.
  if (session && (session.cwd !== request.cwd || session.fingerprint !== request.history.before)) {
    await session.connection.close();
    session = undefined;
  }

  const stray = strayFolder(request.cwd);
  const hadStray = await Bun.file(join(stray, 'SKILL.md')).exists();
  let replaced = false;
  let kept = false;

  try {
    if (session) session.handlers.current = turn;
    else {
      const opened = await openLive(request, turn, signal, { store, connect }, generation);

      session = opened.session;
      replaced = opened.replaced;
    }

    if (session.model !== request.model) {
      await session.connection.setModel(session.sessionId, request.model, signal);
      session.model = request.model;
    }

    // Saved before the prompt, so a turn that is stopped or fails still continues its session.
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

    const response = await session.connection.prompt(
      {
        sessionId: session.sessionId,
        prompt: [
          ...(request.images ?? []).map(({ mimeType, data }) => ({
            type: 'image' as const,
            mimeType,
            data,
          })),
          {
            type: 'text',
            text: promptText(request.message, replaced ? await request.kept?.() : undefined),
          },
        ],
      },
      signal,
    );

    if (!signal.aborted) {
      session.fingerprint = request.history.after;
      await live.keep(request.chat, session);
      kept = true;
    }

    return { stopReason: response.stopReason };
  } finally {
    if (!kept) await session?.connection.close();

    if (!hadStray) rmSync(stray, { recursive: true, force: true });
  }
};
