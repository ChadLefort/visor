import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { RunningTask, TaskId, TaskRuntime } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { WITHOUT_HOOKS } from '@visor/shared/git/project-hooks.node';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { captureGit } from '~/server/processes/git';
import { removeWorktree } from '~/server/repositories/worktrees';
import { durableId } from '~/server/runtime/durable-ids';
import { abortTask, startBackgroundTask } from '~/server/runtime/harness';

import { EXEC_KEEP_MS, EXEC_TAIL_LIMIT, LinkedRunExecRequestSchema } from './linked-runs';
import type { LinkedRunExecReply, LinkedRunExecRequest } from './linked-runs';
import { plainReason } from './peer-carry';
import { checkout, cloneRefusal } from './peer-starts';
import type { CloneDependencies, CloneOnce, Peer } from './peer-starts';
import { execRef, fetchLanded } from './run-bundle';

const logger = getLogger(['visor', 'orchestration', 'peer-exec']);

type StartExec = Extract<LinkedRunExecRequest, { action: 'start' }>;

type Settled = Exclude<LinkedRunExecReply, { refused: string } | { state: 'working' }>;

type PeerExec = (Settled | { state: 'working' }) & { at: number; task?: string };

const PeerExecDoc = defineDoc<{ execs: Record<string, PeerExec> }>({
  kind: 'durable.peer-exec',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ execs: {} }),
});

type ExecInput = { key: string; caller: Peer; request: StartExec };

type Placed = { project: string; folder: string };

type ExecState = { phase: 'prepare' } | ({ phase: 'add' | 'run' | 'running' | 'clean' } & Placed);

const execKey = (caller: Peer, request: Pick<LinkedRunExecRequest, 'origin' | 'exec'>) =>
  `${caller.url} ${request.origin} ${request.exec}`;

const execIn = (key: string) => key.slice(key.lastIndexOf(' ') + 1);

const replyOf = ({ at: _at, task: _task, ...reply }: PeerExec): LinkedRunExecReply => reply;

const git = (args: readonly string[]) => captureGit(args, { stderr: 'ignore', timeout: 120_000 });

const expired = (exec: PeerExec, now: number) =>
  exec.state !== 'working' && now - exec.at > EXEC_KEEP_MS;

const execStore = (dependencies: CloneDependencies) => {
  const root = () => dependencies.root();

  const read = async () =>
    (await dependencies.harness().snapshot(PeerExecDoc, root().id, dependencies.context))?.execs ??
    {};

  return {
    read,
    prune: async () => {
      const now = Date.now();

      if (!Object.values(await read()).some((exec) => expired(exec, now))) return;

      await root().commit(async (tx) => {
        const { execs } = await tx.doc(PeerExecDoc, root().id);

        for (const [key, exec] of Object.entries(execs)) {
          if (expired(exec, now)) delete execs[key];
        }
      }, dependencies.context);
    },
    settle: (key: string, settled: Settled) =>
      root().commit(async (tx) => {
        const { execs } = await tx.doc(PeerExecDoc, root().id);

        if (execs[key]?.state === 'working') execs[key] = { ...settled, at: Date.now() };
      }, dependencies.context),
  };
};

type ExecStore = ReturnType<typeof execStore>;

const unworkable = (landing: Awaited<ReturnType<typeof fetchLanded>>) => {
  if ('refused' in landing) return landing.refused;

  return 'landed' in landing ? undefined : "The conversation's work didn't arrive whole.";
};

const localBranch = (request: StartExec) => `visor-exec-${request.exec}`;

const dropBranch = (project: string, request: StartExec) =>
  git(['-C', project, 'branch', '-D', localBranch(request)]);

const land = async (
  dependencies: CloneDependencies,
  cloneOnce: CloneOnce,
  { caller, request }: ExecInput,
): Promise<Placed> => {
  const project = await checkout(dependencies, cloneOnce, request.repository);

  await dropBranch(project, request);

  const landing = await fetchLanded(
    dependencies.fetchBundle,
    caller.url,
    { origin: request.origin, run: request.exec, repository: request.repository, exec: true },
    {
      repository: project,
      ref: execRef(request.exec),
      local: localBranch(request),
      temp: dependencies.temp,
    },
  );

  const refused = unworkable(landing);

  if (refused) throw new RequestError('invalid-request', refused);

  return { project, folder: join(dependencies.temp, `visor-exec-${request.exec}`) };
};

const checkOut = async ({ project, folder: directory }: Placed, request: StartExec) => {
  const added = await removeWorktree(project, directory)
    .then(() =>
      git([
        '-C',
        project,
        ...WITHOUT_HOOKS,
        'worktree',
        'add',
        '--detach',
        directory,
        localBranch(request),
      ]),
    )
    .finally(() => dropBranch(project, request));

  if (added.code !== 0) {
    throw new RequestError('unavailable', "Git couldn't check the work out here.");
  }
};

type ExecutionEnv = NonNullable<Awaited<ReturnType<Runtime['env']>>>;

const runCommand = async (
  env: ExecutionEnv,
  directory: string,
  request: StartExec,
  minuteMs: number,
  context: Context,
): Promise<Settled> => {
  let tail = '';

  const ran = await env.exec(
    request.command,
    {
      cwd: directory,
      timeout: (request.minutes * minuteMs) / 1000,
      onOutput: (text) => {
        tail = (tail + text).slice(-EXEC_TAIL_LIMIT);
      },
    },
    context,
  );

  if (ran.ok) return { state: 'finished', exitCode: ran.value.exitCode, tail };

  if (ran.error.code === 'aborted') throw ran.error;

  return ran.error.code === 'timeout'
    ? { state: 'finished', timedOut: true, tail }
    : { state: 'failed', note: "The command couldn't run here." };
};

type Runtime = TaskRuntime<ExecInput, ExecState, string, object>;

type Task = RunningTask<ExecInput, ExecState, string>;

const next = (runtime: Runtime, checkpoint: ExecState, context: Context) =>
  runtime.commit(() => ({ status: 'running', checkpoint }) as const, context);

const finish = (runtime: Runtime, context: Context) =>
  runtime.commit(
    () => ({ status: 'terminal', outcome: { status: 'completed', result: 'done' } }) as const,
    context,
  );

const placed = (task: Task): Placed | undefined => {
  const { checkpoint } = task.state;

  return 'folder' in checkpoint
    ? { project: checkpoint.project, folder: checkpoint.folder }
    : undefined;
};

const cleanUp = (where: Placed | undefined) =>
  where &&
  removeWorktree(where.project, where.folder).catch((error: unknown) =>
    logger.warning("A command's worktree could not be removed: {error}", {
      error: error instanceof Error ? error.message : String(error),
    }),
  );

const failure = async (dependencies: CloneDependencies, error: unknown): Promise<Settled> => {
  const { cloneFolder: cloneDirectory } = await dependencies.readSettings();

  return { state: 'failed', note: plainReason(error, [cloneDirectory, dependencies.temp]) };
};

type ExecTaskDependencies = {
  dependencies: CloneDependencies;
  store: ExecStore;
  cloneOnce: CloneOnce;
  minuteMs: number;
};

const execTask = ({ dependencies, store, cloneOnce, minuteMs }: ExecTaskDependencies) =>
  defineTask<ExecInput, ExecState, string>({
    name: 'durable.peer-exec',
    version: 1,
    initial: () => ({ phase: 'prepare' }),
    phases: {
      prepare: async (task, runtime, context) => {
        const where = await land(dependencies, cloneOnce, task.input).catch(
          async (error: unknown) => {
            await store.settle(task.input.key, await failure(dependencies, error));
          },
        );

        return where
          ? next(runtime, { phase: 'add', ...where }, context)
          : finish(runtime, context);
      },
      add: async (task, runtime, context) => {
        const where = placed(task);

        if (!where) return finish(runtime, context);

        const added = await checkOut(where, task.input.request).then(
          () => true,
          async (error: unknown) => {
            await store.settle(task.input.key, await failure(dependencies, error));

            return false;
          },
        );

        return next(runtime, { phase: added ? 'run' : 'clean', ...where }, context);
      },
      run: async (task, runtime, context) => {
        const where = placed(task);
        const env = await runtime.env(context);

        if (!where || !env) return finish(runtime, context);

        await next(runtime, { phase: 'running', ...where }, context);
        await store.settle(
          task.input.key,
          await runCommand(env, where.folder, task.input.request, minuteMs, context),
        );

        return next(runtime, { phase: 'clean', ...where }, context);
      },
      running: async (task, runtime, context) => {
        await store.settle(task.input.key, {
          state: 'failed',
          note: 'Visor restarted here while the command ran, so it stopped.',
        });

        const where = placed(task);

        return where
          ? next(runtime, { phase: 'clean', ...where }, context)
          : finish(runtime, context);
      },
      clean: async (task, runtime, context) => {
        await cleanUp(placed(task));

        return finish(runtime, context);
      },
    },
    abort: async (task, runtime, context) => {
      const { request } = task.input;
      const project = placed(task)?.project ?? (await dependencies.projectFor(request.repository));

      await cleanUp(placed(task));

      if (project) await dropBranch(project, request);

      await store.settle(task.input.key, { state: 'failed', note: 'It was stopped here.' });

      return abortTask(task, runtime, context);
    },
  });

export const parseLinkedRunExec = (input: unknown) =>
  parseRequest(LinkedRunExecRequestSchema, input, 'Name the command and its work.');

export const createPeerExec = (
  dependencies: CloneDependencies,
  cloneOnce: CloneOnce,
  minuteMs = 60_000,
) => {
  const root = () => dependencies.root();
  const store = execStore(dependencies);
  const task = execTask({ dependencies, store, cloneOnce, minuteMs });

  const start = async (caller: Peer, request: StartExec): Promise<LinkedRunExecReply> => {
    const key = execKey(caller, request);
    const known = (await store.read())[key];

    if (known) return replyOf(known);

    const refused =
      !(await dependencies.projectFor(request.repository)) &&
      (await cloneRefusal(dependencies, request.repository));

    if (refused) return { refused };

    await root().commit(async (tx) => {
      const { execs } = await tx.doc(PeerExecDoc, root().id);

      if (execs[key]) return;

      const started = await startBackgroundTask(tx, task, {
        key,
        caller: { url: caller.url, name: caller.name },
        request,
      });

      execs[key] = { state: 'working', at: Date.now(), task: String(started) };
    }, dependencies.context);

    return { state: 'working' };
  };

  const stop = async (key: string) => {
    const known = (await store.read())[key];

    if (known?.state === 'working' && known.task) {
      await dependencies
        .harness()
        .abortTask(durableId<TaskId>(Number(known.task)), dependencies.context);
    }

    const after = (await store.read())[key];

    return after ? replyOf(after) : { refused: "That command isn't one this instance knows." };
  };

  return {
    task,
    working: async () =>
      Object.entries(await store.read()).flatMap(([key, exec]) =>
        exec.state === 'working' ? [execIn(key)] : [],
      ),
    execFor: async (caller: Peer, request: LinkedRunExecRequest): Promise<LinkedRunExecReply> => {
      await store.prune();

      if (request.action === 'start') return start(caller, request);

      if (request.action === 'stop') return stop(execKey(caller, request));

      const known = (await store.read())[execKey(caller, request)];

      return known ? replyOf(known) : { refused: "That command isn't one this instance knows." };
    },
  };
};
