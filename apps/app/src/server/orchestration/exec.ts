import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type {
  Conversation,
  Harness,
  RunningTask,
  TaskRuntime,
  ToolExecutionApi,
} from '@earendil-works/pi-durable';
import { machineOf } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';

import { json } from '~/lib/http/response.server';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { isUnrecognized, turnedAway } from '~/server/link/peer-call';
import { captureGit } from '~/server/processes/git';
import { startBackgroundTask } from '~/server/runtime/harness';
import { fenced } from '~/server/scripts/scripts';
import { ItemDoc } from '~/server/workflow/documents';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

import { originId } from './documents';
import { EXEC_KEEP_MS, LinkedRunExecReplySchema, START_WAIT_MS } from './linked-runs';
import type {
  LinkedRunBundleRequest,
  LinkedRunExecReply,
  LinkedRunExecRequest,
} from './linked-runs';
import type { Peers } from './remote-runs';
import { bundleReply, execRef } from './run-bundle';
import type { RunNews } from './run-news';

type StoredExec = {
  id: string;
  instance: { url: string; name: string };
  command: string;
  minutes: number;
  repository: string;
  worktree: string;
  commit: string;
  at: number;
};

const ExecDoc = defineDoc<{ execs: StoredExec[] }>({
  kind: 'durable.run-exec',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ execs: [] }),
});

type ExecInput = { conversation: string; id: string };

const git = (args: readonly string[], env?: Record<string, string>) =>
  captureGit(args, { stderr: 'ignore', timeout: 120_000, ...(env ? { env } : {}) });

const AUTHOR = {
  GIT_AUTHOR_NAME: 'Visor',
  GIT_AUTHOR_EMAIL: 'visor@localhost',
  GIT_COMMITTER_NAME: 'Visor',
  GIT_COMMITTER_EMAIL: 'visor@localhost',
};

const UNTAKEN = "Git couldn't take this conversation's work to send.";

const commitWork = async (worktree: string, index: string) => {
  const head = await git(['-C', worktree, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);

  const own = await git([
    '-C',
    worktree,
    'rev-parse',
    '--path-format=absolute',
    '--git-path',
    'index',
  ]);

  if (head.code !== 0 || own.code !== 0) return undefined;

  await copyFile(own.stdout.trim(), index);

  const added = await git(['-C', worktree, 'add', '-A'], { GIT_INDEX_FILE: index });

  const tree =
    added.code === 0 && (await git(['-C', worktree, 'write-tree'], { GIT_INDEX_FILE: index }));

  const commit =
    tree &&
    tree.code === 0 &&
    (await git(
      [
        '-C',
        worktree,
        'commit-tree',
        tree.stdout.trim(),
        '-p',
        head.stdout.trim(),
        '-m',
        'Work sent to run a command',
      ],
      AUTHOR,
    ));

  return commit && commit.code === 0 ? commit.stdout.trim() : undefined;
};

const takeWork = async (worktree: string, temp: string) => {
  const directory = await mkdtemp(join(temp, 'visor-run-index-'));

  try {
    const commit = await commitWork(worktree, join(directory, 'index'));

    if (!commit) throw new RequestError('unavailable', UNTAKEN);

    return commit;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

const dropWork = (exec: StoredExec) =>
  git(['-C', exec.worktree, 'update-ref', '-d', execRef(exec.id)]);

type ExecWatchTask = ReturnType<typeof createExecWatchTask>;

export type ExecDependencies = { peers: Peers; temp: string; task: ExecWatchTask };

export type ExecArgs = { instance: string; command: string; minutes: number };

const refusal = (item: { sandboxed?: boolean; readOnly?: unknown }) => {
  if (item.sandboxed) return "A sandboxed conversation can't run commands on another instance.";

  return item.readOnly ? "A memory review only reads, so it can't run commands." : undefined;
};

export const startExec = async (
  dependencies: ExecDependencies,
  api: ToolExecutionApi,
  args: ExecArgs,
  context: Context,
) => {
  const item = (await api.snapshot(ItemDoc, api.conversationId, context))?.item;

  if (!item) throw new Error('Only a conversation Visor tracks can run commands elsewhere.');

  const refused = refusal(item);

  if (refused) throw new Error(refused);

  const { url, name } = dependencies.peers.named(args.instance);
  const instance = { url, name };
  const worktree = item.workspace ?? item.sourceRepo;

  if (!worktree) throw new Error('This conversation has no repository to run a command against.');

  const repository = await dependencies.peers.identity(worktree);

  if (!repository) {
    throw new Error(
      `${worktree} has no origin remote, so ${instance.name} can't find its own checkout of it.`,
    );
  }

  const exec: StoredExec = {
    id: randomUUID(),
    instance,
    command: args.command,
    minutes: args.minutes,
    repository,
    worktree,
    commit: await takeWork(worktree, dependencies.temp),
    at: Date.now(),
  };

  await api.commit(async (tx) => {
    (await tx.doc(ExecDoc, api.conversationId)).execs.push(exec);
    await startBackgroundTask(tx, dependencies.task, { conversation: item.key, id: exec.id });
  }, context);

  return `Sent this conversation's work, uncommitted changes included, to ${instance.name} to run \`${args.command}\`. Its exit code and the end of its output come back here when it finishes.`;
};

type Outcome = Exclude<LinkedRunExecReply, { state: 'working' }> | { away: string };

const asked = async (
  peers: Peers,
  exec: StoredExec,
  request: LinkedRunExecRequest,
): Promise<LinkedRunExecReply | { away: string }> => {
  const { url, name } = exec.instance;

  if (!peers.other(url)) return { refused: `${name} isn't linked to this instance any more.` };

  try {
    const reply = LinkedRunExecReplySchema.safeParse(await peers.exec(url, request));

    return reply.success
      ? reply.data
      : { refused: `${name} answered in a way this instance can't read.` };
  } catch (error) {
    if (error instanceof RequestError && error.code === 'invalid-request') {
      const reason = turnedAway(exec.instance, error, 'run commands');

      return isUnrecognized(error) ? { away: reason } : { refused: reason };
    }

    return { away: `${name} didn't answer.` };
  }
};

const working = (answer: LinkedRunExecReply | { away: string }) =>
  'state' in answer && answer.state === 'working';

const outputOf = (tail: string) =>
  tail.trim() ? `The end of its output:\n\n${fenced(tail)}` : 'It printed nothing.';

const reportOf = (exec: StoredExec, outcome: Outcome) => {
  const lead = `The command \`${exec.command}\` you sent to ${exec.instance.name} is done.`;

  if ('away' in outcome) return `${lead}\n\nIt never reported back: ${outcome.away}`;

  if ('refused' in outcome) return `${lead}\n\nIt didn't run: ${outcome.refused}`;

  if (outcome.state === 'failed') return `${lead}\n\nIt didn't finish: ${outcome.note}`;

  const ended = outcome.timedOut
    ? `It ran out of its ${exec.minutes} minutes and was stopped.`
    : `It exited with ${outcome.exitCode ?? 'no code'}.`;

  return `${lead}\n\n${ended} ${outputOf(outcome.tail)}`;
};

type ExecState = { phase: 'send' | 'wait'; tried?: true };

type Runtime = TaskRuntime<ExecInput, ExecState, string, object>;

type Task = RunningTask<ExecInput, ExecState, string>;

const storedExec = async (task: Task, runtime: Runtime, context: Context) =>
  (await runtime.snapshot(ExecDoc, runtime.conversationId, context))?.execs.find(
    (each) => each.id === task.input.id,
  );

const stopThere = (peers: Peers, exec: StoredExec, task: Task) =>
  asked(peers, exec, { action: 'stop', origin: task.input.conversation, exec: exec.id });

const forgotten = (
  runtime: Runtime,
  id: string,
  outcome: 'completed' | 'aborted',
  context: Context,
) =>
  runtime.commit(async (tx) => {
    const doc = await tx.doc(ExecDoc, runtime.conversationId);

    doc.execs = doc.execs.filter((each) => each.id !== id);

    return outcome === 'completed'
      ? ({ status: 'terminal', outcome: { status: 'completed', result: 'settled' } } as const)
      : ({ status: 'terminal', outcome: { status: 'aborted' } } as const);
  }, context);

const settle = async (runtime: Runtime, exec: StoredExec, outcome: Outcome, context: Context) => {
  const conversation = await runtime.conversation(runtime.conversationId, context);

  await conversation?.submit(
    {
      type: 'input',
      whenBusy: 'followUp',
      content: reportOf(exec, outcome),
      requestId: `run-exec:${exec.id}`,
      entry: { kind: AGENT_REPORT_ENTRY, data: { name: `Command on ${exec.instance.name}` } },
    },
    context,
  );
  await dropWork(exec);
  await forgotten(runtime, exec.id, 'completed', context);
};

const giveUp = async (
  peers: Peers,
  task: Task,
  runtime: Runtime,
  exec: StoredExec,
  context: Context,
) => {
  const stopped = await stopThere(peers, exec, task);

  if ('refused' in stopped) return settle(runtime, exec, { away: stopped.refused }, context);

  return settle(
    runtime,
    exec,
    working(stopped) ? { away: `${exec.instance.name} didn't stop it.` } : stopped,
    context,
  );
};

const ended = (runtime: Runtime, context: Context) =>
  runtime.commit(
    () => ({ status: 'terminal', outcome: { status: 'completed', result: 'gone' } }) as const,
    context,
  );

type ExecWatch = { peers: Peers; newsOf: RunNews; pollMs?: number | undefined };

export const createExecWatchTask = ({ peers, newsOf, pollMs = 5000 }: ExecWatch) =>
  defineTask<ExecInput, ExecState, string>({
    name: 'durable.run-exec',
    version: 1,
    initial: () => ({ phase: 'send' }),
    phases: {
      send: async (task, runtime, context) => {
        const exec = await storedExec(task, runtime, context);

        if (!exec) return ended(runtime, context);

        const { tried } = task.state.checkpoint;
        const until = exec.at + START_WAIT_MS;

        if (tried && runtime.now() > until) return giveUp(peers, task, runtime, exec, context);

        const kept = await git(['-C', exec.worktree, 'update-ref', execRef(exec.id), exec.commit]);

        if (kept.code !== 0) {
          return settle(runtime, exec, { state: 'failed', note: UNTAKEN }, context);
        }

        if (!tried) {
          await runtime.commit(
            () => ({ status: 'running', checkpoint: { phase: 'send', tried: true } }) as const,
            context,
          );
        }

        const answer = await asked(peers, exec, {
          action: 'start',
          origin: task.input.conversation,
          exec: exec.id,
          repository: exec.repository,
          command: exec.command,
          minutes: exec.minutes,
        });

        if (working(answer)) {
          return runtime.commit(
            () => ({ status: 'running', checkpoint: { phase: 'wait' } }) as const,
            context,
          );
        }

        if ('away' in answer) {
          return runtime.now() <= until
            ? runtime.sleepUntil(runtime.now() + pollMs, { phase: 'send', tried: true }, context)
            : giveUp(peers, task, runtime, exec, context);
        }

        return settle(runtime, exec, answer, context);
      },
      wait: async (task, runtime, context) => {
        const exec = await storedExec(task, runtime, context);

        if (!exec) return ended(runtime, context);

        const news = await newsOf(exec.instance.url, exec.id);

        const answer = await asked(peers, exec, {
          action: 'look',
          origin: task.input.conversation,
          exec: exec.id,
        });

        if (!working(answer) && !('away' in answer)) {
          return settle(runtime, exec, answer, context);
        }

        if (runtime.now() > exec.at + exec.minutes * 60_000 + EXEC_KEEP_MS) {
          const note = `${exec.instance.name} never said how it went.`;

          return settle(
            runtime,
            exec,
            'away' in answer ? answer : { state: 'failed', note },
            context,
          );
        }

        await news.changed('away' in answer ? pollMs : news.within(pollMs), context);

        return runtime.sleepUntil(runtime.now(), { phase: 'wait' }, context);
      },
    },
    abort: async (task, runtime, context) => {
      const exec = await storedExec(task, runtime, context);

      if (!exec) return ended(runtime, context);

      await stopThere(peers, exec, task);
      await dropWork(exec);

      return forgotten(runtime, exec.id, 'aborted', context);
    },
  });

type BundleDependencies = {
  harness: () => Harness;
  root: () => Conversation;
  context: Context;
  temp: string;
};

export const execBundle = async (
  dependencies: BundleDependencies,
  caller: { url: string; name: string },
  request: LinkedRunBundleRequest,
) => {
  const id = await originId(dependencies, request.origin);

  const execs =
    id && (await dependencies.harness().snapshot(ExecDoc, id, dependencies.context))?.execs;

  const exec = execs && execs.find((each) => each.id === request.run);

  if (!exec || machineOf(exec.instance.url) !== caller.url) {
    return json(404, { error: `That isn't work sent to ${caller.name}.` });
  }

  if (exec.repository !== request.repository) {
    return json(409, { error: 'That work is in another repository.' });
  }

  return bundleReply(exec.worktree, execRef(exec.id), Boolean(request.full), dependencies.temp);
};
