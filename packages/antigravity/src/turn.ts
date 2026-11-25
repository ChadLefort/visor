import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
} from '@agentclientprotocol/sdk/unstable';
import {
  AntigravityAcpConnection,
  type AntigravityConnectionOptions,
} from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { sessionModes } from 'pi-antigravity-acp-provider/src/acp/session-state.ts';
import type { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import { type Mode, pickAccessMode } from './modes';

/** What a turn shows as it happens, in the order Antigravity sends it. */
export type TurnEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool'; id: string; title: string; kind?: string; status?: string; output?: string }
  | { type: 'plan'; entries: { content: string; status: string }[] };

export type PermissionQuestion = {
  title: string;
  options: { id: string; label: string }[];
};

export type TurnRequest = {
  /** The chat's Pi session, which its saved Antigravity session is kept under. */
  sessionKey: string;
  /** The folder Antigravity works in: the chat's own. */
  cwd: string;
  /** What the owner just sent, and nothing Visor wrote. */
  message: string;
  /** The Antigravity model, including its thinking level. */
  model: string;
  /** What Antigravity was sent before this message, and with it; a saved session continues only when it matches. */
  history: { before: string; after: string };
  /** What the owner attached, for Antigravity to look at. */
  images?: { mimeType: string; data: string }[];
  /** What Antigravity was sent so far, asked for only when a new session replaces a saved one. */
  kept?: () => Promise<string>;
  /** The owner's Gemini API key, when that is how they signed in. */
  apiKey?: string;
  /** The permission mode the chat chose; the most permissive one on offer when it isn't. */
  access?: string;
  mcp?: McpServer;
};

export type TurnHandlers = {
  onEvent: (event: TurnEvent) => void;
  /** Where a permission request goes: to the owner, who answers with an option or declines. */
  ask: (question: PermissionQuestion, signal: AbortSignal) => Promise<string | undefined>;
  /** The modes the session offered, for the chat's choices. */
  onModes?: (modes: Mode[]) => void;
  /** The message is about to be handed to Antigravity, which puts it in the session. */
  onPrompt?: () => Promise<void>;
};

export type TurnConnect = (options: AntigravityConnectionOptions) => AntigravityAcpConnection;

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

const eventsOf = ({ update }: SessionNotification): TurnEvent[] => {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
      return update.content.type === 'text' ? [{ type: 'text', delta: update.content.text }] : [];
    case 'tool_call':
    case 'tool_call_update': {
      const output = toolOutput(update.content);

      return [
        {
          type: 'tool',
          id: update.toolCallId,
          title: text(update.title),
          ...(update.kind ? { kind: update.kind } : {}),
          ...(update.status ? { status: update.status } : {}),
          ...(output ? { output } : {}),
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

// Antigravity takes the owner's Gemini API key as its sign-in when that's how they signed in.
const signInWithKey = async (
  connection: AntigravityAcpConnection,
  initialize: Awaited<ReturnType<AntigravityAcpConnection['initialize']>>,
  apiKey: string,
  signal: AbortSignal,
) => {
  const method = initialize.authMethods?.find((candidate) => {
    const meta = candidate._meta as Record<string, unknown> | null | undefined;

    return 'api-key' in (meta ?? {}) || /api key/iu.test(candidate.name);
  });

  if (!method) throw new Error("This Antigravity server doesn't take a Gemini API key.");

  await connection.authenticate({ methodId: method.id, _meta: { 'api-key': apiKey } }, signal);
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

  if (request.apiKey) await signInWithKey(connection, initialize, request.apiKey, signal);

  const mcpServers = request.mcp ? [request.mcp] : [];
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

/**
 * One owner message to Antigravity: its saved session for the chat, or a new one, with the Visor
 * tools as an MCP server. Antigravity runs its own tools in the chat's folder, and whatever it asks
 * the owner goes through `ask`. A process lives only for the turn; agy keeps the session on disk.
 */
export const runTurn = async (
  request: TurnRequest,
  handlers: TurnHandlers,
  signal: AbortSignal,
  { store, connect }: { store: AcpSessionStore; connect: TurnConnect },
) => {
  const permission = async ({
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
  };

  const connection = connect({
    cwd: request.cwd,
    handlers: {
      onUpdate: (notification) => {
        for (const event of eventsOf(notification)) handlers.onEvent(event);
      },
      onPermission: permission,
    },
  });

  const stray = strayFolder(request.cwd);
  const hadStray = await Bun.file(join(stray, 'SKILL.md')).exists();

  try {
    const { sessionId, replaced } = await openSession(connection, request, store, signal);

    const modes = sessionModes(connection.getSessionState(sessionId));

    if (modes) {
      handlers.onModes?.(modes.availableModes.map(({ id, name }) => ({ id, name })));

      const mode = pickAccessMode(modes.availableModes, request.access);

      if (mode && mode !== modes.currentModeId) await connection.setMode(sessionId, mode, signal);
    }

    await connection.setModel(sessionId, request.model, signal);

    // Saved before the prompt, so a turn that is stopped or fails still continues its session.
    store.save({
      piSessionId: request.sessionKey,
      acpSessionId: sessionId,
      acpModelId: request.model,
      cwd: request.cwd,
      messageCount: 0,
      historyFingerprint: request.history.after,
      lastActive: Date.now(),
    });

    await handlers.onPrompt?.();

    const response = await connection.prompt(
      {
        sessionId,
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

    return { stopReason: response.stopReason };
  } finally {
    await connection.close();

    if (!hadStray) rmSync(stray, { recursive: true, force: true });
  }
};

/** The permission modes a session offers, from one started only to read them. */
export const probeModes = async (connect: TurnConnect) => {
  const folder = ensureWorkFolder();
  const connection = connect({ cwd: folder });

  try {
    await connection.initialize();

    return sessionModes(await connection.newSession(folder))?.availableModes.map(
      ({ id, name }) => ({ id, name }),
    );
  } finally {
    await connection.close();
  }
};
