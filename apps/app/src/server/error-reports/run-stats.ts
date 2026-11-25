import {
  type ConversationId,
  defineExtension,
  type Extension,
  GenerationTask,
  hook,
  type JsonObject,
  LiveDoc,
  type TaskId,
  ToolTask,
} from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';

import { type ErrorReporter, errorReporter, type SpanHandle } from './reporter';

type Run = {
  /** The run's first input, which tells one run from the next when Pi Durable hands over in one commit. */
  input: number;
  span: SpanHandle;
  model?: { id: string; provider: string };
  tools: Set<TaskId>;
};

/**
 * What a run of Pi Durable work says about itself, as spans: each run, and under it each tool call,
 * with the model, the provider, the tool's name, how long it took and whether it failed. No prompt,
 * reply, argument, result or token count is ever read here.
 *
 * Every method does nothing while reports are off, so the hooks cost a call and a lookup.
 */
export const createRunStats = (reporter: Pick<ErrorReporter, 'startSpan' | 'running'>) => {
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
    /** A run begins: its model comes with its first response. */
    runStarted: (conversation: ConversationId, input: number) => {
      if (runs.has(conversation)) return;

      const span = reporter.startSpan({
        name: 'invoke_agent',
        op: 'gen_ai.invoke_agent',
        attributes: { 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': 'Visor' },
      });

      if (span) runs.set(conversation, { input, span, tools: new Set() });
    },
    /** A response names the model and provider the run is on, the first of which stays. */
    responded: (conversation: ConversationId, model: { id: string; provider: string }) => {
      const run = runs.get(conversation);

      if (!run || run.model) return;

      run.model = model;
      run.span.set({ 'gen_ai.request.model': model.id, 'gen_ai.system': model.provider });
    },
    /** A conversation's run that began with `input`, ended by whatever means: answered, failed or stopped. */
    runEnded: endRun,
    /** The first input of the conversation's run that's being traced, to tell it from the next. */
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
    /** Which model and provider a conversation's run is on, for tagging what fails in it. */
    modelOf: (conversation: ConversationId) => {
      const model = runs.get(conversation)?.model;

      return model && { model: model.id, provider: model.provider };
    },
    /** Whether anything's worth looking for: reports are on, or a span is still open. */
    watching: () => reporter.running() || runs.size > 0,
  };
};

export type RunStats = ReturnType<typeof createRunStats>;

export const runStats = createRunStats(errorReporter);

/**
 * What a tool is called in a report, from where it comes from: the name of one that Visor or Pi
 * defines, which `extensions` hold, and `mcp` for any other, since an MCP server and its tools are
 * named by whoever runs it, and a name can say who that is.
 */
export const ownToolNames = (extensions: readonly Extension[]) => {
  let own: ReadonlySet<string> | undefined;

  return (tool: string) => {
    own ??= new Set(extensions.flatMap(({ tools }) => tools?.map(({ name }) => name) ?? []));

    return own.has(tool) ? tool : 'mcp';
  };
};

/** Pi Durable's own hooks, which see each run's model and each tool call as they start and end. */
export const createRunStatsExtension = (stats: RunStats, nameOf: (tool: string) => string) =>
  defineExtension({
    name: 'visor.run-stats',
    hooks: [
      hook(GenerationTask, {
        // Every provider's response reaches this, which the request hooks don't: a provider that
        // doesn't build a request body never calls `beforeProviderRequest`.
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The first input of the run a live state holds, which names it; none once the run answered or ended. */
const firstInput = (live: JsonObject) => {
  const input =
    isRecord(live.run) && Array.isArray(live.run.inputs) ? live.run.inputs[0] : undefined;

  return typeof input === 'number' ? input : undefined;
};

// A run the owner stopped, or a reset ended, isn't a failure of the work.
const STOPPED = ['aborted', 'reset'];

/** Whether the live state records that the run that began with `input` ended in failure. */
const failedRun = (live: JsonObject, input: number) => {
  const failure = live.runFailure;

  return (
    isRecord(failure) &&
    Array.isArray(failure.inputs) &&
    failure.inputs[0] === input &&
    !STOPPED.includes(String(failure.reason))
  );
};

/** Whether this commit set `run` whole, as starting a run does, and not just a field of one going. */
const setsRun = (ops: readonly (readonly unknown[])[]) =>
  ops.some(
    ({ 0: kind, 1: path }) =>
      kind === 's' && Array.isArray(path) && path.length === 1 && path[0] === 'run',
  );

/**
 * Follows each conversation's `pi.live` document, where Pi Durable keeps run control: a run begins
 * when a commit sets `run`, and ends when its first input is no longer the run's, which is how every
 * run ends, answered, failed or stopped, and how one hands over to the next queued run in a single
 * commit. A run already going when reports are turned on has no span, and the next one does.
 */
export const observeRunEnds = (harness: Harness, stats: RunStats = runStats) =>
  harness.observeCommits({
    advance: ({ changes }) => {
      if (!stats.watching()) return;

      for (const change of changes) {
        if (
          change.type !== 'document' ||
          change.kind !== 'change' ||
          change.record.kind !== LiveDoc.definition.kind ||
          change.conversationId === undefined
        )
          continue;

        const input = firstInput(change.value);
        const going = stats.inputOf(change.conversationId);

        if (going !== undefined && going !== input)
          stats.runEnded(change.conversationId, failedRun(change.value, going));

        if (input !== undefined && setsRun(change.ops))
          stats.runStarted(change.conversationId, input);
      }
    },
    end: () => {},
  });
