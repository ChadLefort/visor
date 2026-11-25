import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import type { Context } from '@earendil-works/chord/context';
import type { JsonValue } from '@earendil-works/chord/json';
import { defineTool, ProviderDoc, type ToolExecutionApi } from '@earendil-works/pi-durable';
import { arr, obj, opt, str } from '@earendil-works/pi-schema';
import { ANTIGRAVITY, type TurnDetails, type TurnStep } from '@visor/shared/agent-turn';
import { toolRegistration } from '@visor/shared/tool-catalog';
import type { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';
import { ensureAntigravityAcpReady } from 'pi-antigravity-acp-provider/src/acp/setup.ts';
import { MANAGED_AUTH_MARKER } from 'pi-antigravity-acp-provider/src/constants.ts';

import type { Mode } from './modes';
import { antigravitySessions, connectAntigravity } from './provider';
import { keptConversation } from './relay';
import {
  ensureWorkFolder,
  type PermissionQuestion,
  runTurn,
  type TurnConnect,
  type TurnEvent,
} from './turn';

/** What the chat gives the turn that only the app knows. */
export type TurnHost = {
  /** The chat's folder and permission mode. */
  settings: (api: ToolExecutionApi, context: Context) => Promise<{ cwd?: string; access?: string }>;
  /**
   * Visor's tools for the turn as an MCP server, closed when it ends; none when it can't offer
   * them. Each call it runs goes to `record`.
   */
  mcp: (
    api: ToolExecutionApi,
    context: Context,
    record: (step: TurnStep) => void,
  ) => Promise<{ server: McpServer; close: () => void } | undefined>;
  /** Waits for the owner's answer to the question `id`, which the turn's details already show. */
  answer: (api: ToolExecutionApi, id: string, signal: AbortSignal) => Promise<string | undefined>;
  /** The permission modes a session offered. */
  offered: (modes: Mode[]) => void;
};

const Message = obj({
  message: str(),
  model: str(),
  history: obj({ before: str(), after: str() }),
  images: opt(arr(obj({ mimeType: str(), data: str() }))),
});

// How many of the latest entries the kept conversation is read from.
const KEPT_ENTRIES = 2000;

const merge = (steps: TurnStep[], event: Extract<TurnEvent, { type: 'tool' | 'plan' }>) => {
  if (event.type === 'plan') {
    const index = steps.findIndex((step) => step.type === 'plan');

    if (index === -1) steps.push(event);
    else steps[index] = event;

    return;
  }

  const index = steps.findIndex((step) => step.type === 'tool' && step.id === event.id);
  const known = steps[index];

  if (known?.type === 'tool')
    steps[index] = {
      ...known,
      title: event.title || known.title,
      kind: event.kind ?? known.kind,
      status: event.status ?? known.status,
      output: event.output ?? known.output,
    };
  else steps.push({ ...event, kind: event.kind ?? 'other', status: event.status ?? 'pending' });
};

/** What a turn runs on: the server being ready, the chats' saved sessions, and how to reach the server. */
export type TurnParts = {
  ready: (onProgress: (message: string) => void) => Promise<void>;
  store: AcpSessionStore;
  connect: TurnConnect;
};

const REAL_PARTS: TurnParts = {
  ready: ensureAntigravityAcpReady,
  store: antigravitySessions,
  connect: connectAntigravity,
};

// What the call shows while it runs: its steps, the question it waits on, and whether the message
// was sent. One write after another, and the last awaited, since the call can't write once it returns.
const trackDetails = (api: ToolExecutionApi, context: Context) => {
  const details: TurnDetails = { steps: [] };
  let shown: Promise<void> = Promise.resolve();
  // One question at a time, since the details hold the one the owner is answering.
  let asking: Promise<unknown> = Promise.resolve();

  const show = () => {
    shown = shown.then(() => api.details(details as unknown as JsonValue, context));

    return shown;
  };

  const ask = (
    { title, options }: PermissionQuestion,
    answer: (id: string) => Promise<string | undefined>,
  ) => {
    const asked = asking.then(async () => {
      const id = crypto.randomUUID();

      details.pending = { id, title, options };
      await show();

      try {
        return await answer(id);
      } finally {
        delete details.pending;
        await show();
      }
    });

    asking = asked.catch(() => undefined);

    return asked;
  };

  return { details, show, ask, written: () => shown };
};

/**
 * The owner's message to Antigravity, as a Durable tool so its run, stop and recovery belong to the
 * chat. The Visor tools it asks for run as this call's nested calls.
 */
export const createTurnTool = (host: TurnHost, parts: TurnParts = REAL_PARTS) =>
  defineTool({
    ...toolRegistration('antigravity'),
    description: "Sends the owner's message to Antigravity, which answers it with its own tools.",
    parameters: Message,
    callers: ['model'],
    execute: async (args, api, context) => {
      const sessionKey = (await api.snapshot(ProviderDoc, api.conversationId, context))?.sessionId;

      if (!sessionKey) throw new Error('This chat has no session for Antigravity to keep.');

      await parts.ready((message) => api.output(`${message}\n`));

      const record = trackDetails(api, context);
      const { details, show } = record;

      const settings = await host.settings(api, context);
      const { access } = settings;
      const cwd = settings.cwd ?? ensureWorkFolder();

      const apiKey = (await api.models.getAuth(ANTIGRAVITY).catch(() => undefined))?.auth.apiKey;

      // What Antigravity was sent so far, read from the transcript when a new session needs it.
      const kept = () =>
        api.commit(async (tx) => {
          const { items } = await tx.scanEntries(
            { conversationId: api.conversationId, order: 'descending' },
            KEPT_ENTRIES,
          );

          return keptConversation([...items].reverse().flatMap((entry) => entry.model ?? []));
        }, context);

      const mcp = await host.mcp(api, context, (step) => {
        details.steps.push(step);
        void show();
      });

      let reply = '';

      try {
        await runTurn(
          {
            ...args,
            sessionKey,
            cwd,
            kept,
            ...(apiKey && apiKey !== MANAGED_AUTH_MARKER ? { apiKey } : {}),
            ...(access ? { access } : {}),
            ...(mcp ? { mcp: mcp.server } : {}),
          },
          {
            onEvent: (event) => {
              if (event.type === 'text') {
                reply += event.delta;
                api.output(event.delta);

                return;
              }

              merge(details.steps, event);
              void show();
            },
            ask: (question, signal) => record.ask(question, (id) => host.answer(api, id, signal)),
            onModes: host.offered,
            onPrompt: () => {
              details.sent = true;

              return show();
            },
          },
          context.abortSignal ?? new AbortController().signal,
          parts,
        );
      } finally {
        mcp?.close();
      }

      await record.written();

      return {
        output: [{ type: 'text', text: reply }],
        details: details as unknown as JsonValue,
      };
    },
  });
