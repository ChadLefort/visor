import {
  type ConversationId,
  defineExtension,
  GenerationTask,
  hook,
  LiveDoc,
  type TaskId,
  ToolTask,
} from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';

import { type ErrorReporter, errorReporter, type SpanHandle } from './reporter';

type Run = { span: SpanHandle; model: string; provider: string; tools: Set<TaskId> };

/**
 * What a run of Pi Durable work says about itself, as spans: each run, and under it each tool call,
 * with the model, the provider, the tool's name, how long it took and whether it failed. No prompt,
 * reply, argument, result or token count is ever read here.
 *
 * Every method does nothing while reports are off, so the hooks cost a call and a check.
 */
export const createRunStats = (reporter: Pick<ErrorReporter, 'startSpan'>) => {
  const runs = new Map<ConversationId, Run>();
  const tools = new Map<TaskId, { span: SpanHandle; conversation: ConversationId }>();

  const endRun = (conversation: ConversationId, failed: boolean) => {
    const run = runs.get(conversation);

    if (!run) return;

    runs.delete(conversation);

    // A tool call that never reported back ended with its run.
    for (const task of run.tools) {
      tools.get(task)?.span.end(true);
      tools.delete(task);
    }

    run.span.end(failed);
  };

  return {
    /** The first request of a run, which names the model. A run already going keeps its span. */
    runStarted: (conversation: ConversationId, model: { id: string; provider: string }) => {
      if (runs.has(conversation)) return;

      const span = reporter.startSpan({
        name: 'invoke_agent',
        op: 'gen_ai.invoke_agent',
        attributes: {
          'gen_ai.operation.name': 'invoke_agent',
          'gen_ai.agent.name': 'Visor',
          'gen_ai.request.model': model.id,
          'gen_ai.system': model.provider,
        },
      });

      if (span)
        runs.set(conversation, {
          span,
          model: model.id,
          provider: model.provider,
          tools: new Set(),
        });
    },
    /** A run's end, by whatever means: it answered, failed or was stopped. */
    runEnded: endRun,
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
          'gen_ai.request.model': run.model,
          'gen_ai.system': run.provider,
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
    /** Which model and provider a conversation's run is on, for tagging what fails in it. */
    modelOf: (conversation: ConversationId) => {
      const run = runs.get(conversation);

      return run && { model: run.model, provider: run.provider };
    },
    active: () => runs.size > 0,
  };
};

export type RunStats = ReturnType<typeof createRunStats>;

export const runStats = createRunStats(errorReporter);

/** Pi Durable's own hooks, which see each run's model and each tool call as they start and end. */
export const runStatsExtension = defineExtension({
  name: 'visor.run-stats',
  hooks: [
    hook(GenerationTask, {
      beforeProviderRequest: ({ model }, api) => {
        runStats.runStarted(api.conversationId, model);

        return undefined;
      },
    }),
    hook(ToolTask, {
      beforeTool: (call, api) => {
        runStats.toolStarted(api.taskId, api.conversationId, call.name);

        return undefined;
      },
      afterTool: (_call, result, api) => {
        runStats.toolEnded(
          api.taskId,
          result.isError === true ||
            result.diagnostics?.some(({ severity }) => severity === 'error') === true,
        );

        return undefined;
      },
    }),
  ],
});

/**
 * Ends a conversation's run span when Pi Durable removes the run from its live state, which is how
 * every run ends: answered, failed or stopped. A failure leaves `runFailure` beside it.
 */
export const observeRunEnds = (harness: Harness, stats: RunStats = runStats) =>
  harness.observeCommits({
    advance: ({ changes }) => {
      if (!stats.active()) return;

      for (const change of changes) {
        if (
          change.type === 'document' &&
          change.kind === 'change' &&
          change.record.kind === LiveDoc.definition.kind &&
          change.conversationId !== undefined &&
          !('run' in change.value)
        )
          stats.runEnded(change.conversationId, 'runFailure' in change.value);
      }
    },
    end: () => {},
  });
