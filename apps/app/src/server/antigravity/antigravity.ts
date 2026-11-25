import type { Context } from '@earendil-works/chord/context';
import {
  defineExtension,
  type JsonObject,
  type ToolExecutionApi,
} from '@earendil-works/pi-durable';
import { offeredModes } from '@visor/antigravity/modes';
import { createTurnTool, type TurnHost } from '@visor/antigravity/turn-tool';
import { AGENT_MCP_PATH, AGENT_MCP_TOKEN_ENV, AGENT_MCP_URL_ENV } from '@visor/shared/agent-mcp';
import { INTERACTIVE_ONLY, type TurnStep } from '@visor/shared/agent-turn';
import type { CliCapabilities } from '@visor/shared/cli-capabilities';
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
  /** Where the backend answers, which the MCP bridge calls. */
  origin: string;
  capabilities: () => Promise<CliCapabilities>;
  /** Visor's own CLI, which runs the bridge. */
  cli: () => string;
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
  { agentMcp, origin, capabilities, cli }: Omit<Dependencies, 'modesFile'>,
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
        { name: AGENT_MCP_URL_ENV, value: `${origin}${AGENT_MCP_PATH}` },
        { name: AGENT_MCP_TOKEN_ENV, value: session.token },
      ],
    },
  };
};

// Whatever picked the model, a turn runs only in a chat the owner is in.
const requireChat = async (api: ToolExecutionApi, context: Context) => {
  const { owner, item } = await readOwnedItem(api, api.conversationId, context);

  if (owner !== api.conversationId || !item || hasStages(item) || isUnattended(item))
    throw new Error(INTERACTIVE_ONLY);
};

/**
 * Antigravity as an agent in a chat: its turn tool, the Visor tools it can use over MCP, and the
 * questions it puts to the owner, which wait here for an answer.
 */
export const createAntigravity = ({ modesFile, ...dependencies }: Dependencies) => {
  const waiting = new Map<string, (optionId?: string) => void>();
  const key = (conversationId: string, id: string) => `${conversationId}:${id}`;

  void Bun.file(modesFile)
    .json()
    .then((value: unknown) => {
      const modes = ModesSchema.safeParse(value);

      if (modes.success) offeredModes.restore(modes.data);
    })
    .catch(() => undefined);

  offeredModes.watch((modes) => {
    void Bun.write(modesFile, JSON.stringify(modes));
  });

  const host: TurnHost = {
    settings: async (api, context) => {
      await requireChat(api, context);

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
    extension: defineExtension({ name: 'durable.antigravity', tools: [createTurnTool(host)] }),
    /** The owner's answer to a question Antigravity asked; false when nothing waits on it. */
    answer: (conversationId: string, id: string, optionId?: string) => {
      const settle = waiting.get(key(conversationId, id));

      settle?.(optionId);

      return Boolean(settle);
    },
  };
};

export type Antigravity = ReturnType<typeof createAntigravity>;
