import type { Context } from '@earendil-works/chord/context';
import {
  defineExtension,
  type JsonObject,
  type ToolExecutionApi,
} from '@earendil-works/pi-durable';
import { createOfferedModes, type Mode } from '@visor/antigravity/modes';
import { connectAntigravity } from '@visor/antigravity/provider';
import { probeModes } from '@visor/antigravity/turn';
import { createTurnTool, type TurnHost, type TurnParts } from '@visor/antigravity/turn-tool';
import { AGENT_MCP_PATH, AGENT_MCP_TOKEN_ENV, AGENT_MCP_URL_ENV } from '@visor/shared/agent-mcp';
import { ANTIGRAVITY, INTERACTIVE_ONLY, type TurnStep } from '@visor/shared/agent-turn';
import type { CliCapabilities } from '@visor/shared/cli-capabilities';
import { SEND_ENTRY } from '@visor/shared/send-notes';
import { agentMcpTool } from '@visor/shared/tool-catalog';
import { hasStages } from '@visor/shared/types';
import * as z from 'zod';

import { isUnattended } from '@/server/automation/gate';
import type { AgentMcp } from '@/server/mcp/agent-mcp';
import { readOwnedItem } from '@/server/workflow/documents';

import { AccessDoc } from './access';

type Dependencies = {
  agentMcp: AgentMcp;
  /** Where the modes Antigravity offered are kept, so chats can choose before a session starts. */
  modesFile: string;
  /** Where this machine reaches the backend, which the MCP bridge calls. */
  url: string;
  capabilities: () => Promise<CliCapabilities>;
  /** Visor's own CLI, which runs the bridge. */
  cli: () => string;
  /** What a turn runs on, when it isn't Google's server. */
  parts?: TurnParts;
};

const ModesSchema = z.array(z.object({ id: z.string(), name: z.string() }));

const outputText = (value: unknown): string => {
  if (typeof value === 'string') return value;

  if (Array.isArray(value))
    return value
      .map((item: unknown) =>
        typeof item === 'object' && item !== null && 'text' in item && typeof item.text === 'string'
          ? item.text
          : '[image]',
      )
      .join('\n');

  return value === undefined ? '' : JSON.stringify(value);
};

const MAX_STEP_OUTPUT = 2000;

type Mcp = NonNullable<Awaited<ReturnType<TurnHost['mcp']>>>;

// The Visor tools this chat has that an agent with tools of its own gets, run as the turn's nested calls.
const openVisorTools = async (
  { agentMcp, url, capabilities, cli }: Omit<Dependencies, 'modesFile' | 'parts'>,
  api: ToolExecutionApi,
  context: Context,
  record: (step: TurnStep) => void,
): Promise<Mcp | undefined> => {
  const offered = await capabilities();

  if (offered.status !== 'ready' || !offered.capabilities.includes('mcp-bridge')) return undefined;

  const tools = (await api.agent(context)).callable.filter(({ name }) => agentMcpTool(name));

  const session = agentMcp.open({
    tools: async () =>
      tools.map(({ name, description, parameters }) => ({
        name,
        description,
        inputSchema: { ...parameters },
      })),
    call: async (name, args) => {
      if (!tools.some((tool) => tool.name === name))
        return { text: `${name} isn't offered in this chat.`, isError: true };

      const result = await api.executeTool(name, args as JsonObject, context);

      const text =
        outputText(result.structuredOutput) ||
        result.diagnostics.map(({ message }) => message).join('\n');

      record({
        type: 'tool',
        id: crypto.randomUUID(),
        title: name,
        kind: 'visor',
        status: result.isError ? 'failed' : 'completed',
        output: text.slice(0, MAX_STEP_OUTPUT),
      });

      return { text, isError: result.isError };
    },
  });

  return {
    close: session.close,
    server: {
      name: 'visor',
      command: cli(),
      args: ['mcp-bridge'],
      env: [
        { name: AGENT_MCP_URL_ENV, value: `${url}${AGENT_MCP_PATH}` },
        { name: AGENT_MCP_TOKEN_ENV, value: session.token },
      ],
    },
  };
};

// A turn answers the owner's own message in a chat they're in. Whatever picked the model, a chat an
// agent started, a stage's, a cron's or a subagent's never reaches Antigravity, and neither does a
// message that isn't the owner's, like a subagent's or a council's report.
const requireOwnerMessage = async (api: ToolExecutionApi, context: Context) => {
  const { owner, item } = await readOwnedItem(api, api.conversationId, context);

  if (
    owner !== api.conversationId ||
    !item ||
    hasStages(item) ||
    isUnattended(item) ||
    item.origin === 'agent'
  )
    throw new Error(INTERACTIVE_ONLY);

  if ((await api.agent(context)).model?.provider !== ANTIGRAVITY)
    throw new Error("This chat isn't on an Antigravity model.");

  const entries = await api.commit(
    async (tx) =>
      (await tx.scanEntries({ conversationId: api.conversationId, order: 'descending' }, 20)).items,
    context,
  );

  const call = entries.findIndex((entry) =>
    entry.model?.some(
      (message) =>
        message.role === 'assistant' &&
        message.content.some((block) => block.type === 'toolCall' && block.id === api.callId),
    ),
  );

  // The nearest input before the call, past the system entries Pi writes between them.
  const input = entries
    .slice(call + 1)
    .find((entry) => entry.model?.some(({ role }) => role === 'user'));

  if (call === -1 || input?.kind !== SEND_ENTRY) throw new Error(INTERACTIVE_ONLY);
};

/**
 * Antigravity as an agent in a chat: its turn tool, the Visor tools it can use over MCP, and the
 * questions it puts to the owner, which wait here for an answer.
 */
export const createAntigravity = ({ modesFile, parts, ...dependencies }: Dependencies) => {
  const waiting = new Map<string, (optionId?: string) => void>();
  const key = (conversationId: string, id: string) => `${conversationId}:${id}`;

  const offered = createOfferedModes();
  const connect = parts?.connect ?? connectAntigravity;

  void Bun.file(modesFile)
    .json()
    .then((value: unknown) => {
      const modes = ModesSchema.safeParse(value);

      if (modes.success) offered.restore(modes.data);
    })
    .catch(() => undefined);

  offered.watch((modes) => {
    void Bun.write(modesFile, JSON.stringify(modes));
  });

  let probing: Promise<unknown> | undefined;

  // What Antigravity offers, from a session started only to ask once nothing has said.
  const modes = async (): Promise<Mode[] | undefined> => {
    if (!offered.get()) {
      probing ??= probeModes(connect)
        .then((found) => found && offered.set(found))
        .catch(() => undefined)
        .finally(() => {
          probing = undefined;
        });

      await probing;
    }

    return offered.get();
  };

  const host: TurnHost = {
    settings: async (api, context) => {
      await requireOwnerMessage(api, context);

      const [agent, access] = await Promise.all([
        api.agent(context),
        api.snapshot(AccessDoc, api.conversationId, context),
      ]);

      return {
        ...(agent.cwd ? { cwd: agent.cwd } : {}),
        ...(access?.mode ? { access: access.mode } : {}),
      };
    },
    mcp: (api, context, record) => openVisorTools(dependencies, api, context, record),
    offered: offered.set,
    answer: (api, id, signal) =>
      new Promise((resolve) => {
        const at = key(String(api.conversationId), id);

        const settle = (optionId?: string) => {
          waiting.delete(at);
          signal.removeEventListener('abort', onAbort);
          resolve(optionId);
        };

        const onAbort = () => settle();

        waiting.set(at, settle);
        signal.addEventListener('abort', onAbort, { once: true });
      }),
  };

  return {
    extension: defineExtension({
      name: 'durable.antigravity',
      tools: [createTurnTool(host, parts)],
    }),
    modes,
    /** The owner's answer to a question Antigravity asked; false when nothing waits on it. */
    answer: (conversationId: string, id: string, optionId?: string) => {
      const settle = waiting.get(key(conversationId, id));

      settle?.(optionId);

      return Boolean(settle);
    },
  };
};

export type Antigravity = ReturnType<typeof createAntigravity>;
