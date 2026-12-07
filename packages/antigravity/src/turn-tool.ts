import type { McpServer } from '@agentclientprotocol/sdk/unstable';
import type { Context } from '@earendil-works/chord/context';
import { copyJson } from '@earendil-works/chord/json';
import { defineTool, ProviderDoc } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { arr, obj, opt, str } from '@earendil-works/pi-schema';
import { getLogger } from '@logtape/logtape';
import type { TurnDetails, TurnStep } from '@visor/shared/agents/agent-turn';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';
import type { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import type { LiveSessions } from './live';
import { loadAntigravityBackend } from './provider';
import { keptConversation } from './relay';
import type { PermissionQuestion, TurnConnect, TurnEvent, TurnHandlers, TurnLimits } from './turn';

const logger = getLogger(['visor', 'antigravity']);

export type TurnHost = {
  settings: (
    api: ToolExecutionApi,
    context: Context,
  ) => Promise<{ cwd?: string; limits?: TurnLimits }>;
  mcp: (api: ToolExecutionApi) => McpServer | undefined;
  answer: (api: ToolExecutionApi, id: string, signal: AbortSignal) => Promise<string | undefined>;
  during: <T>(api: ToolExecutionApi, context: Context, turn: () => Promise<T>) => Promise<T>;
};

const Message = obj({
  message: str(),
  model: str(),
  history: obj({ before: str(), after: str() }),
  images: opt(arr(obj({ mimeType: str(), data: str() }))),
});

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

  if (known?.type === 'tool') {
    steps[index] = {
      ...known,
      title: event.title || known.title,
      kind: event.kind ?? known.kind,
      status: event.status ?? known.status,
      output: event.output ?? known.output,
      path: event.path ?? known.path,
      input: event.input ?? known.input,
      edits: event.edits ?? known.edits,
    };
  } else steps.push({ ...event, kind: event.kind ?? 'other', status: event.status ?? 'pending' });
};

export type TurnParts = {
  ready: (onProgress: (message: string) => void) => Promise<void>;
  store: AcpSessionStore;
  connect: TurnConnect;
};

const loadTurnParts = async (): Promise<TurnParts> => {
  const { ensureReady, sessions, connect } = await loadAntigravityBackend();

  return { ready: ensureReady, store: sessions, connect };
};

// Serialize detail writes and await the last before returning, since tool calls can't write after return.
const trackDetails = (api: ToolExecutionApi, context: Context) => {
  const details: TurnDetails = { steps: [] };
  let shown: Promise<void> = Promise.resolve();
  let asking: Promise<unknown> = Promise.resolve();

  const show = () => {
    shown = shown
      .then(() => api.details(copyJson(details, { omitUndefinedProperties: true }), context))
      .catch((error: unknown) => {
        logger.warning('Antigravity turn details could not be updated: {error}', { error });
      });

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

const keptHistory = (api: ToolExecutionApi, context: Context) => () =>
  api.commit(async (tx) => {
    const { items } = await tx.scanEntries(
      { conversationId: api.conversationId, order: 'descending' },
      KEPT_ENTRIES,
    );

    return keptConversation([...items].reverse().flatMap((entry) => entry.model ?? []));
  }, context);

const turnHandlers = (
  host: TurnHost,
  api: ToolExecutionApi,
  record: ReturnType<typeof trackDetails>,
) => {
  const { details, show } = record;
  let reply = '';

  const handlers: TurnHandlers = {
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
    onPrompt: () => {
      details.sent = true;

      return show();
    },
  };

  return { handlers, reply: () => reply };
};

export const createTurnTool = (host: TurnHost, live: LiveSessions, parts?: TurnParts) =>
  defineTool({
    ...toolRegistration('antigravity'),
    description: "Sends the owner's message to Antigravity, which answers it with its own tools.",
    parameters: Message,
    callers: ['model'],
    execute: (args, api, context) =>
      host.during(api, context, async () => {
        const sessionKey = (await api.snapshot(ProviderDoc, api.conversationId, context))
          ?.sessionId;

        if (!sessionKey) throw new Error('This chat has no session for Antigravity to keep.');

        const [active, { ensureWorkDirectory, runTurn }] = await Promise.all([
          parts ?? loadTurnParts(),
          import('./turn'),
        ]);

        await active.ready((message) => api.output(`${message}\n`));

        const record = trackDetails(api, context);
        const { handlers, reply } = turnHandlers(host, api, record);

        const settings = await host.settings(api, context);
        const cwd = settings.cwd ?? ensureWorkDirectory();

        try {
          await runTurn(
            {
              ...args,
              chat: String(api.conversationId),
              sessionKey,
              cwd,
              kept: keptHistory(api, context),
              mcp: () => host.mcp(api),
              ...(settings.limits ? { limits: settings.limits } : {}),
            },
            handlers,
            context.abortSignal ?? new AbortController().signal,
            { ...active, live },
          );
        } finally {
          // A stopped or failed turn keeps the steps it showed, which can't be written once it has returned.
          await record.written();
        }

        return {
          output: [{ type: 'text' as const, text: reply() }],
          details: copyJson(record.details, { omitUndefinedProperties: true }),
        };
      }),
  });
