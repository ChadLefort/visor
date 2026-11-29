import {
  defineExtension,
  GenerationTask,
  hook,
  LiveDoc,
  ToolTask,
} from '@earendil-works/pi-durable';
import type {
  ConversationId,
  Extension,
  Harness,
  JsonObject,
  TaskId,
} from '@earendil-works/pi-durable';
import { LooseTextSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { ErrorReporter, SpanHandle } from './reporter';

type Run = {
  input: number;
  span: SpanHandle;
  model?: { id: string; provider: string };
  tools: Set<TaskId>;
};

export const createRunStats = (reporter: Pick<ErrorReporter, 'startSpan' | 'running'>) => {
  const runs = new Map<ConversationId, Run>();
  const tools = new Map<TaskId, { span: SpanHandle; conversation: ConversationId }>();

  const endRun = (conversation: ConversationId, failed: boolean) => {
    const run = runs.get(conversation);

    if (!run) return;

    runs.delete(conversation);

    for (const task of run.tools) {
      tools.get(task)?.span.end(true);
      tools.delete(task);
    }

    run.span.end(failed);
  };

  return {
    runStarted: (conversation: ConversationId, input: number) => {
      if (runs.has(conversation)) return;

      const span = reporter.startSpan({
        name: 'invoke_agent',
        op: 'gen_ai.invoke_agent',
        attributes: { 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': 'Visor' },
      });

      if (span) runs.set(conversation, { input, span, tools: new Set() });
    },
    responded: (conversation: ConversationId, model: { id: string; provider: string }) => {
      const run = runs.get(conversation);

      if (!run || run.model) return;

      run.model = model;
      run.span.set({ 'gen_ai.request.model': model.id, 'gen_ai.system': model.provider });
    },
    runEnded: endRun,
    inputOf: (conversation: ConversationId) => runs.get(conversation)?.input,
    toolStarted: (task: TaskId, conversation: ConversationId, name: string) => {
      const run = runs.get(conversation);

      if (!run || tools.has(task)) return;

      const span = reporter.startSpan({
        name: `execute_tool ${name}`,
        op: 'gen_ai.execute_tool',
        under: run.span,
        attributes: {
          'gen_ai.operation.name': 'execute_tool',
          'gen_ai.tool.name': name,
          ...(run.model && {
            'gen_ai.request.model': run.model.id,
            'gen_ai.system': run.model.provider,
          }),
        },
      });

      if (!span) return;

      tools.set(task, { span, conversation });
      run.tools.add(task);
    },
    toolEnded: (task: TaskId, failed: boolean) => {
      const call = tools.get(task);

      if (!call) return;

      tools.delete(task);
      runs.get(call.conversation)?.tools.delete(task);
      call.span.end(failed);
    },
    modelOf: (conversation: ConversationId) => {
      const model = runs.get(conversation)?.model;

      return model && { model: model.id, provider: model.provider };
    },
    watching: () => reporter.running() || runs.size > 0,
  };
};

export type RunStats = ReturnType<typeof createRunStats>;

// Report user-configured MCP tool names as 'mcp' so third-party server/tool names never leak.
export const ownToolNames = (extensions: readonly Extension[]) => {
  let own: ReadonlySet<string> | undefined;

  return (tool: string) => {
    own ??= new Set(extensions.flatMap(({ tools }) => tools?.map(({ name }) => name) ?? []));

    return own.has(tool) ? tool : 'mcp';
  };
};

export const createRunStatsExtension = (stats: RunStats, nameOf: (tool: string) => string) =>
  defineExtension({
    name: 'visor.run-stats',
    hooks: [
      hook(GenerationTask, {
        // Every provider reaches afterResponse; non-HTTP providers skip beforeProviderRequest.
        afterResponse: ({ model, provider }, api) => {
          stats.responded(api.conversationId, { id: model, provider });
        },
      }),
      hook(ToolTask, {
        beforeTool: (call, api) => {
          stats.toolStarted(api.taskId, api.conversationId, nameOf(call.name));

          return undefined;
        },
        afterTool: (_call, result, api) => {
          stats.toolEnded(
            api.taskId,
            result.isError === true ||
              result.diagnostics?.some(({ severity }) => severity === 'error') === true,
          );

          return undefined;
        },
      }),
    ],
  });

const RunningSchema = z.object({
  run: z.object({ inputs: z.tuple([z.number()], z.unknown()) }),
});

const FailureSchema = z.object({
  runFailure: z.object({
    inputs: z.tuple([z.unknown()], z.unknown()),
    reason: LooseTextSchema,
  }),
});

const firstInput = (live: JsonObject) => {
  const running = z.safeParse(RunningSchema, live);

  return running.success ? running.data.run.inputs[0] : undefined;
};

const STOPPED = new Set(['aborted', 'reset']);

const failedRun = (live: JsonObject, input: number) => {
  const failed = z.safeParse(FailureSchema, live);

  return (
    failed.success &&
    failed.data.runFailure.inputs[0] === input &&
    !STOPPED.has(failed.data.runFailure.reason)
  );
};

// Pi Durable starts a run by replacing the whole `run` key; mid-run updates patch nested fields.
const setsRun = (ops: readonly (readonly unknown[])[]) =>
  ops.some(
    ({ 0: kind, 1: path }) =>
      kind === 's' && Array.isArray(path) && path.length === 1 && path[0] === 'run',
  );

export const observeRunEnds = (harness: Harness, stats: RunStats) =>
  harness.observeCommits({
    advance: ({ changes }) => {
      if (!stats.watching()) return;

      for (const change of changes) {
        if (
          change.type !== 'document' ||
          change.kind !== 'change' ||
          change.record.kind !== LiveDoc.definition.kind ||
          change.conversationId === undefined
        ) {
          continue;
        }

        const input = firstInput(change.value);
        const going = stats.inputOf(change.conversationId);

        if (going !== undefined && going !== input) {
          stats.runEnded(change.conversationId, failedRun(change.value, going));
        }

        if (input !== undefined && setsRun(change.ops)) {
          stats.runStarted(change.conversationId, input);
        }
      }
    },
    end: () => {},
  });
