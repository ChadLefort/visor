import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import type { Context } from '@earendil-works/chord/context';
import type { JsonValue } from '@earendil-works/chord/json';
import { defineTool, ProviderDoc, type ToolExecutionApi } from '@earendil-works/pi-durable';
import { obj, opt, str } from '@earendil-works/pi-schema';
import type { TurnDetails, TurnStep } from '@visor/shared/agent-turn';
import { toolRegistration } from '@visor/shared/tool-catalog';
import type { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';
import { ensureAntigravityAcpReady } from 'pi-antigravity-acp-provider/src/acp/setup.ts';

import { offeredModes } from './modes';
import { antigravitySessions, connectAntigravity } from './provider';
import { ensureWorkFolder, runTurn, type TurnConnect, type TurnEvent } from './turn';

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
};

const Message = obj({
  message: str(),
  model: str(),
  history: obj({ before: str(), after: str() }),
  kept: opt(str()),
});

const merge = (steps: TurnStep[], event: Exclude<TurnEvent, { type: 'text' }>) => {
  if (event.type === 'thought') {
    const last = steps.at(-1);

    if (last?.type === 'thought') last.text += event.delta;
    else steps.push({ type: 'thought', text: event.delta });

    return;
  }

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
      ...event,
      title: event.title || known.title,
      output: event.output ?? known.output,
    };
  else steps.push(event);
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

      const details: TurnDetails = { steps: [] };
      const show = () => api.details(details as unknown as JsonValue, context);

      const settings = await host.settings(api, context);
      const { access } = settings;
      const cwd = settings.cwd ?? ensureWorkFolder();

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
            ask: async ({ title, options }, signal) => {
              const id = crypto.randomUUID();

              details.pending = { id, title, options };
              await show();

              try {
                return await host.answer(api, id, signal);
              } finally {
                delete details.pending;
                await show();
              }
            },
            onModes: offeredModes.set,
          },
          context.abortSignal ?? new AbortController().signal,
          parts,
        );
      } finally {
        mcp?.close();
      }

      return {
        output: [{ type: 'text', text: reply }],
        details: details as unknown as JsonValue,
      };
    },
  });
