import { existsSync, mkdirSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
} from '@agentclientprotocol/sdk/unstable';
import { isRecord } from '@visor/shared/json-shape';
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
      path?: string;
      input?: Record<string, unknown>;
      edits?: { before: string; after: string }[];
    }
  | { type: 'plan'; entries: { content: string; status: string }[] };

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
  /** Asked for each time a server opens, so every session gets a server entry of its own. */
  mcp?: () => McpServer | undefined;
};

export type TurnHandlers = {
  onEvent: (event: TurnEvent) => void;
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

// The file agy leaves in a session's folder, and the folders it makes for it, innermost first.
const strayPaths = (cwd: string) => ({
  file: join(cwd, ...STRAY_SKILLS, 'SKILL.md'),
  folders: STRAY_SKILLS.map((_, index) => join(cwd, ...STRAY_SKILLS.slice(0, index + 1))).reverse(),
});

/** Takes back what agy wrote into the chat's folder, and nothing that was there before the turn. */
const strayCleanup = (cwd: string) => {
  const { file, folders } = strayPaths(cwd);

  if (existsSync(file)) return () => undefined;

  const made = folders.filter((folder) => !existsSync(folder));

  return () => {
    rmSync(file, { force: true });

    for (const folder of made) {
      try {
        rmdirSync(folder);
      } catch {
        // Something else is in it now, so it and the folders above it stay.

        return;
      }
    }
  };
};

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

    // Returning `cancelled` aborts the whole turn; prefer agy's reject option when the user declines.
    const rejected = options.find(({ kind }) => kind === 'reject_once' || kind === 'reject_always');
    const optionId = choice ?? rejected?.optionId;

    return optionId
      ? { outcome: { outcome: 'selected', optionId } }
      : { outcome: { outcome: 'cancelled' } };
  },
});

const runUnprompted = async (
  connection: AntigravityAcpConnection,
  sessionId: string,
  signal: AbortSignal,
) => {
  const modes = sessionModes(connection.getSessionState(sessionId));

  if (modes?.currentModeId !== YOLO && modes?.availableModes.some(({ id }) => id === YOLO))
    await connection.setMode(sessionId, YOLO, signal);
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

    await runUnprompted(connection, sessionId, signal);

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

export const runTurn = async (
  request: TurnRequest,
  handlers: TurnHandlers,
  signal: AbortSignal,
  { store, connect, live }: { store: AcpSessionStore; connect: TurnConnect; live: LiveSessions },
) => {
  const turn = connectionHandlers(handlers, signal);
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
      const opened = await openLive(request, turn, signal, { store, connect }, generation);

      session = opened.session;
      replaced = opened.replaced;
      live.begin(request.chat, session);
    }

    if (session.model !== request.model) {
      await session.connection.setModel(session.sessionId, request.model, signal);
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
    if (!kept && session) await live.drop(request.chat, session);

    removeStray();
  }
};
