import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import type { Context } from '@earendil-works/chord/context';
import { defineTask, LiveDoc, NestedCallDoc, ToolTask } from '@earendil-works/pi-durable';
import type {
  ConversationId,
  Harness,
  JsonObject,
  NestedToolExecutionResult,
  TaskId,
  ToolExecutionApi,
} from '@earendil-works/pi-durable';
import { MCP_CALL_MINUTES } from '@visor/shared/tools/agent-mcp';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { abortTask, startBackgroundTask } from '~/server/runtime/harness';
import { createKeyedRateLimit } from '~/server/runtime/rate-limit';
import { serialize } from '~/server/runtime/serialize';

import type { McpToolResult } from './agent-mcp';
import { MCP_CALL_ENTRY } from './call-entry';
import { mcpParent, newMcpKey } from './call-id';
import type { McpIdentity } from './tokens';

type Content = McpToolResult['content'];

type CallResult = Pick<NestedToolExecutionResult, 'structuredOutput' | 'isError' | 'diagnostics'>;

export type RunningTurn = { api: ToolExecutionApi; context: Context };

const BlockSchema = z.union([
  z.object({ type: z.literal('image'), data: z.string(), mimeType: z.string() }),
  z.object({ type: z.literal('text'), text: z.string() }),
]);

const ItemsSchema = z.array(JsonObjectSchema);

const block = (value: unknown): Content => {
  if (typeof value === 'string') return value ? [{ type: 'text', text: value }] : [];

  const known = z.safeParse(BlockSchema, value);

  if (known.success) return known.data.type === 'text' ? block(known.data.text) : [known.data];

  return value === undefined ? [] : [{ type: 'text', text: JSON.stringify(value) }];
};

// A nested call returns a schema-less tool's bounded output as one item or as the content list.
const contentOf = (value: unknown): Content => {
  const items = z.safeParse(ItemsSchema, value);

  return items.success ? items.data.flatMap(block) : block(value);
};

const toMcp = ({ structuredOutput, isError, diagnostics }: CallResult): McpToolResult => ({
  content: [
    ...contentOf(structuredOutput),
    ...diagnostics.map(({ severity, message }) => ({
      type: 'text' as const,
      text: `[${severity}] ${message}`,
    })),
  ],
  isError,
});

export const failure = (message: string): McpToolResult => ({
  content: [{ type: 'text', text: message }],
  isError: true,
});

const INTERRUPTED = failure('The call was interrupted and may have partially run.');

const NESTED_KEY = 'call';

type CallInput = { name: string; arguments: JsonObject };

/**
 * A client's call has no model turn to belong to, so this task stands where one would: it makes the
 * call a nested `pi.tool` task of its own, which resolves the tool among the chat's, validates,
 * runs the hooks and bounds the output exactly as it does for a script's call.
 */
export const mcpCallTask = defineTask<
  CallInput,
  { phase: 'call' } | { phase: 'settle' },
  CallResult | null
>({
  name: 'durable.mcp-call',
  version: 1,
  initial: () => ({ phase: 'call' }),
  phases: {
    call: async (task, runtime, context) => {
      await runtime.commit(async (tx) => {
        const state = await tx.doc(NestedCallDoc, runtime.taskId, NESTED_KEY, null);
        const parentCallId = mcpParent(String(runtime.taskId));

        state.taskId = await tx.createTask(
          ToolTask,
          {
            kind: 'nested',
            parent: runtime.taskId,
            parentCallId,
            key: NESTED_KEY,
            call: { type: 'toolCall', id: `${parentCallId}/${NESTED_KEY}`, ...task.input },
            progress: false,
          },
          { ownership: { kind: 'task', taskId: runtime.taskId }, abandonOnRestart: true },
        );

        return {
          status: 'waiting',
          checkpoint: { phase: 'settle' },
          on: [state.taskId],
          policy: 'allSettled',
        };
      }, context);
    },
    settle: async (task, runtime, context) => {
      const state = await runtime.snapshot(NestedCallDoc, runtime.taskId, NESTED_KEY, context);
      const result = state?.result ?? null;
      const shown = result ? toMcp(result) : INTERRUPTED;

      const record = {
        ...task.input,
        content: shown.content.flatMap((item): JsonObject[] => {
          if (item.type === 'image') return [{ type: 'image', mimeType: item.mimeType }];

          return item.type === 'text' ? [{ type: 'text', text: item.text }] : [];
        }),
        isError: shown.isError,
      };

      await runtime.commit(async (tx) => {
        await tx.appendEntry(runtime.conversationId, { kind: MCP_CALL_ENTRY, data: record });

        return { status: 'terminal', outcome: { status: 'completed', result } };
      }, context);
    },
  },
  abort: async (task, runtime, context) => {
    const owned = await runtime.ownedTasks(context);

    await Promise.all(owned.map(({ id }) => runtime.abortOwned(id, context)));
    await abortTask(task, runtime, context);
  },
});

const CALLS_PER_MINUTE = 300;

type Dependencies = {
  harness: () => Harness;
  turn: (chat: ConversationId) => RunningTurn | undefined;
  timeoutMs?: number;
  callsPerMinute?: number;
};

const stop = (harness: Harness, task: TaskId | undefined) =>
  task === undefined ? undefined : harness.abortTask(task, BACKGROUND_CONTEXT);

// A cancelled wait leaves a turn's nested call running, so it is found by its call id and stopped.
const underTurn = async (
  harness: Harness,
  { api, context }: RunningTurn,
  { name, args }: { name: string; args: JsonObject },
  signal: AbortSignal,
) => {
  const key = newMcpKey();

  try {
    return await api.executeTool(name, args, withAbortSignal(signal, context), { key });
  } catch (error) {
    if (!signal.aborted) throw error;

    const live = await harness.snapshot(LiveDoc, api.conversationId, BACKGROUND_CONTEXT);
    const slot = live?.nestedTools?.find(({ callId }) => callId === `${api.callId}/${key}`);

    await stop(harness, slot?.taskId);

    throw error;
  }
};

const asTask = async (
  harness: Harness,
  chat: ConversationId,
  { name, args }: { name: string; args: JsonObject },
  signal: AbortSignal,
) => {
  const conversation = await harness.conversation(chat, BACKGROUND_CONTEXT);

  if (!conversation) throw new Error('This chat is gone.');

  const task = await conversation.commit(
    (tx) =>
      startBackgroundTask(tx, mcpCallTask, { name, arguments: args }, { abandonOnRestart: true }),
    BACKGROUND_CONTEXT,
  );

  try {
    const { state } = await harness.waitForTask(task, withAbortSignal(signal, BACKGROUND_CONTEXT));

    return state.outcome.status === 'completed' ? state.outcome.result : null;
  } catch (error) {
    if (signal.aborted) await stop(harness, task);

    throw error;
  }
};

export const createMcpGate = ({
  harness,
  turn,
  timeoutMs = MCP_CALL_MINUTES * 60_000,
  callsPerMinute = CALLS_PER_MINUTE,
}: Dependencies) => {
  const calls = createKeyedRateLimit({ limit: callsPerMinute });

  return {
    callable: async (chat: ConversationId) => {
      const conversation = await harness().conversation(chat, BACKGROUND_CONTEXT);

      if (!conversation) throw new Error('This chat is gone.');

      return (await conversation.agent(BACKGROUND_CONTEXT)).callable;
    },
    run: async (
      identity: McpIdentity,
      chat: ConversationId,
      tool: { name: string; sequential: boolean },
      args: JsonObject,
      signal: AbortSignal,
    ): Promise<McpToolResult> => {
      if (!calls.take(String(chat))) {
        return failure(
          `Visor takes ${callsPerMinute} calls a minute from one caller. Wait a minute, then go on.`,
        );
      }

      const running = identity.kind === 'chat' ? turn(chat) : undefined;

      if (identity.kind === 'chat' && !running) {
        return failure("This chat's Antigravity turn has ended, so its tools have too.");
      }

      const timeout = AbortSignal.timeout(timeoutMs);
      const ended = AbortSignal.any([signal, timeout]);
      const call = { name: tool.name, args };

      const run = async () => {
        ended.throwIfAborted();

        return running
          ? underTurn(harness(), running, call, ended)
          : asTask(harness(), chat, call, ended);
      };

      try {
        // Pi Durable runs a model's sequential calls one at a time, but a nested call at once.
        const result = await (tool.sequential ? serialize(`mcp-call:${String(chat)}`, run) : run());

        return result ? toMcp(result) : INTERRUPTED;
      } catch (error) {
        if (timeout.aborted) return failure(`${tool.name} took too long and was stopped.`);

        return failure(error instanceof Error ? error.message : 'The tool failed.');
      }
    },
  };
};

export type McpGate = ReturnType<typeof createMcpGate>;
