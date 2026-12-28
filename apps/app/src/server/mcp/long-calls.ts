import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server';

export const importMcpTasks = () => import('@modelcontextprotocol/server/ext/tasks');

type McpTasksModule = Awaited<ReturnType<typeof importMcpTasks>>;

// oxlint-disable-next-line visor/comments -- Claude Code gives up on an HTTP call after five minutes without progress
const PROGRESS_MS = 15_000;

const TASK_AFTER_MS = 10_000;

const TASK_TTL_MS = 60 * 60_000;
const TASK_POLL_MS = 2000;

const reportProgress = ({ mcpReq }: ServerContext, everyMs: number) => {
  const progressToken = mcpReq._meta?.progressToken;

  if (progressToken === undefined) return undefined;

  const started = Date.now();
  let progress = 0;

  return setInterval(() => {
    progress += 1;

    const seconds = Math.round((Date.now() - started) / 1000);

    mcpReq
      .notify({
        method: 'notifications/progress',
        params: { progressToken, progress, message: `Still running after ${seconds} seconds.` },
      })
      .catch(() => undefined);
  }, everyMs);
};

export type LongCallTiming = { taskAfterMs?: number; progressMs?: number };

export const createLongCalls = (
  { InMemoryTaskStore, TasksExtension, declaresTasksExtension }: McpTasksModule,
  { taskAfterMs = TASK_AFTER_MS, progressMs = PROGRESS_MS }: LongCallTiming = {},
) => {
  const store = new InMemoryTaskStore();

  const extension = new TasksExtension(store, {
    defaultTtlMs: TASK_TTL_MS,
    defaultPollIntervalMs: TASK_POLL_MS,
  });

  const asTask = async (ctx: ServerContext, running: Promise<CallToolResult>, stop: () => void) => {
    const task = await extension.create(ctx);
    const handle = store.handle(task.taskId);

    handle.signal.addEventListener('abort', stop, { once: true });
    void running.then(
      (result) => handle.complete(result),
      (error: unknown) =>
        handle.fail({
          code: -32_603,
          message: error instanceof Error ? error.message : 'It failed.',
        }),
    );

    return task;
  };

  return {
    extension,
    close: () => store.close(),
    run: async (
      ctx: ServerContext,
      removed: AbortSignal,
      call: (signal: AbortSignal) => Promise<CallToolResult>,
    ) => {
      const { signal } = ctx.mcpReq;
      const controller = new AbortController();
      const stop = () => controller.abort();

      if (signal.aborted || removed.aborted) stop();

      signal.addEventListener('abort', stop, { once: true });
      removed.addEventListener('abort', stop, { once: true });

      const late = Promise.withResolvers<undefined>();
      const running = call(controller.signal);
      const progress = reportProgress(ctx, progressMs);

      const deadline = declaresTasksExtension(ctx)
        ? setTimeout(() => late.resolve(undefined), taskAfterMs)
        : undefined;

      try {
        const result = await Promise.race([running, late.promise]);

        if (result || signal.aborted) return result ?? (await running);

        signal.removeEventListener('abort', stop);

        return await asTask(ctx, running, stop);
      } catch (error) {
        stop();
        running.catch(() => undefined);

        throw error;
      } finally {
        clearInterval(progress);
        clearTimeout(deadline);
        signal.removeEventListener('abort', stop);
      }
    },
  };
};

export type LongCalls = ReturnType<typeof createLongCalls>;
