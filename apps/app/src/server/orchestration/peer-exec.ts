import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { RunningTask, TaskRuntime } from '@earendil-works/pi-durable';
import {
  EXEC_KEEP_MS,
  EXEC_TAIL_LIMIT,
  LinkedRunExecRequestSchema,
} from '@visor/shared/link/linked-runs';
import type { LinkedRunExecReply, LinkedRunExecRequest } from '@visor/shared/link/linked-runs';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { chatShell } from '~/server/processes/environment';
import { captureGit } from '~/server/processes/git';
import { abortTask, startBackgroundTask } from '~/server/runtime/harness';

import { createCloner } from './clone';
import { plainReason } from './peer-carry';
import { checkout, cloneRefusal } from './peer-starts';
import type { CloneDependencies, CloneOnce, Peer } from './peer-starts';
import { execRef, fetchLanded } from './run-bundle';

type StartExec = Extract<LinkedRunExecRequest, { action: 'start' }>;

type Settled = Exclude<LinkedRunExecReply, { refused: string } | { state: 'working' }>;

type PeerExec = (Settled | { state: 'working' }) & { at: number };

const PeerExecDoc = defineDoc<{ execs: Record<string, PeerExec> }>({
  kind: 'durable.peer-exec',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ execs: {} }),
});

type ExecInput = { key: string; caller: Peer; request: StartExec };

type Prepared = { project: string; folder: string };

type ExecState = { phase: 'prepare' } | ({ phase: 'run' | 'running' | 'clean' } & Prepared);

const execKey = (caller: Peer, request: Pick<LinkedRunExecRequest, 'origin' | 'exec'>) =>
  `${caller.url} ${request.origin} ${request.exec}`;

const replyOf = ({ at: _at, ...reply }: PeerExec): LinkedRunExecReply => reply;

const git = (args: readonly string[]) => captureGit(args, { stderr: 'ignore', timeout: 120_000 });

const execStore = (dependencies: CloneDependencies) => {
  const root = () => dependencies.root();

  return {
    read: async (key: string) =>
      (await dependencies.harness().snapshot(PeerExecDoc, root().id, dependencies.context))?.execs[
        key
      ],
    settle: (key: string, settled: Settled) =>
      root().commit(async (tx) => {
        const { execs } = await tx.doc(PeerExecDoc, root().id);

        if (execs[key]) execs[key] = { ...settled, at: Date.now() };
      }, dependencies.context),
  };
};

type ExecStore = ReturnType<typeof execStore>;

const unworkable = (landing: Awaited<ReturnType<typeof fetchLanded>>) => {
  if ('refused' in landing) return landing.refused;

  return 'landed' in landing ? undefined : "The conversation's work didn't arrive whole.";
};

const prepare = async (
  dependencies: CloneDependencies,
  cloneOnce: CloneOnce,
  { caller, request }: ExecInput,
): Promise<Prepared> => {
  const project = await checkout(dependencies, cloneOnce, request.repository);
  const local = `visor-exec-${request.exec}`;

  const landing = await fetchLanded(
    (asked, dest) => dependencies.fetchBundle(caller.url, asked, dest),
    { origin: request.origin, run: request.exec, repository: request.repository, exec: true },
    { repository: project, ref: execRef(request.exec), local, temp: dependencies.temp },
  );

  const refused = unworkable(landing);

  if (refused) throw new WorkflowControlError('invalid-request', refused);

  const folder = await mkdtemp(join(dependencies.temp, 'visor-exec-'));
  const added = await git(['-C', project, 'worktree', 'add', '--detach', folder, local]);

  await git(['-C', project, 'branch', '-D', local]);

  if (added.code !== 0) {
    await rm(folder, { recursive: true, force: true });

    throw new WorkflowControlError('unavailable', "Git couldn't check the work out here.");
  }

  return { project, folder };
};

const removeWorktree = async ({ project, folder }: Prepared) => {
  await git(['-C', project, 'worktree', 'remove', '--force', folder]);
  await rm(folder, { recursive: true, force: true });
  await git(['-C', project, 'worktree', 'prune']);
};

const runCommand = async (
  folder: string,
  request: StartExec,
  context: Context,
): Promise<Settled> => {
  let tail = '';

  const ran = await chatShell(folder).exec(
    request.command,
    {
      cwd: folder,
      timeout: request.minutes * 60,
      onOutput: (text) => {
        tail = (tail + text).slice(-EXEC_TAIL_LIMIT);
      },
    },
    context,
  );

  if (ran.ok) return { state: 'finished', exitCode: ran.value.exitCode, tail };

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

const prepared = (task: Task): Prepared | undefined => {
  const { checkpoint } = task.state;

  return 'folder' in checkpoint
    ? { project: checkpoint.project, folder: checkpoint.folder }
    : undefined;
};

const execTask = (dependencies: CloneDependencies, store: ExecStore, cloneOnce: CloneOnce) =>
  defineTask<ExecInput, ExecState, string>({
    name: 'durable.peer-exec',
    version: 1,
    initial: () => ({ phase: 'prepare' }),
    phases: {
      prepare: async (task, runtime, context) => {
        const ready = await prepare(dependencies, cloneOnce, task.input).catch(
          async (error: unknown) => {
            const { cloneFolder } = await dependencies.readSettings();

            await store.settle(task.input.key, {
              state: 'failed',
              note: plainReason(error, [cloneFolder, dependencies.temp]),
            });
          },
        );

        return ready
          ? next(runtime, { phase: 'run', ...ready }, context)
          : finish(runtime, context);
      },
      run: async (task, runtime, context) => {
        const ready = prepared(task);

        if (!ready) return finish(runtime, context);

        await next(runtime, { phase: 'running', ...ready }, context);
        await store.settle(
          task.input.key,
          await runCommand(ready.folder, task.input.request, context),
        );

        return next(runtime, { phase: 'clean', ...ready }, context);
      },
      running: async (task, runtime, context) => {
        const ready = prepared(task);

        await store.settle(task.input.key, {
          state: 'failed',
          note: 'Visor restarted here while the command ran, so it stopped.',
        });

        return ready
          ? next(runtime, { phase: 'clean', ...ready }, context)
          : finish(runtime, context);
      },
      clean: async (task, runtime, context) => {
        const ready = prepared(task);

        if (ready) await removeWorktree(ready);

        return finish(runtime, context);
      },
    },
    abort: async (task, runtime, context) => {
      const ready = prepared(task);

      if (ready) await removeWorktree(ready);

      await store.settle(task.input.key, { state: 'failed', note: 'It was stopped here.' });

      return abortTask(task, runtime, context);
    },
  });

export const createPeerExec = (dependencies: CloneDependencies) => {
  const root = () => dependencies.root();
  const store = execStore(dependencies);
  const task = execTask(dependencies, store, createCloner());

  const start = async (caller: Peer, request: StartExec): Promise<LinkedRunExecReply> => {
    const key = execKey(caller, request);
    const known = await store.read(key);

    if (known) return replyOf(known);

    const refused =
      !(await dependencies.projectFor(request.repository)) &&
      (await cloneRefusal(dependencies, request.repository));

    if (refused) return { refused };

    await root().commit(async (tx) => {
      const { execs } = await tx.doc(PeerExecDoc, root().id);
      const now = Date.now();

      for (const [each, exec] of Object.entries(execs)) {
        if (exec.state !== 'working' && now - exec.at > EXEC_KEEP_MS) delete execs[each];
      }

      if (execs[key]) return;

      execs[key] = { state: 'working', at: now };
      await startBackgroundTask(tx, task, {
        key,
        caller: { url: caller.url, name: caller.name },
        request,
      });
    }, dependencies.context);

    return { state: 'working' };
  };

  return {
    task,
    execFor: async (caller: Peer, input: unknown): Promise<LinkedRunExecReply> => {
      const request = parseRequest(
        LinkedRunExecRequestSchema,
        input,
        'Name the command and its work.',
      );

      if (request.action === 'start') return start(caller, request);

      const known = await store.read(execKey(caller, request));

      return known ? replyOf(known) : { refused: "That command isn't one this instance knows." };
    },
  };
};
