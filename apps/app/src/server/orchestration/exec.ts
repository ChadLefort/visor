import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineDoc, defineTask } from '@earendil-works/pi-durable';
import type { Conversation, Harness, ToolExecutionApi, Tx } from '@earendil-works/pi-durable';
import { EXEC_KEEP_MS, LinkedRunExecReplySchema } from '@visor/shared/link/linked-runs';
import type {
  LinkedRunBundleRequest,
  LinkedRunExecReply,
  LinkedRunExecRequest,
} from '@visor/shared/link/linked-runs';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';

import { json } from '~/lib/http/response.server';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { captureGit } from '~/server/processes/git';
import { abortTask } from '~/server/runtime/harness';
import { fenced } from '~/server/scripts/scripts';
import { BoardDoc, ItemDoc, ticketId } from '~/server/workflow/documents';
import { AGENT_REPORT_ENTRY } from '~/server/workflow/subagents/documents';

import type { Peers } from './remote-runs';
import { bundleReply, execRef } from './run-bundle';

type StoredExec = {
  id: string;
  instance: { url: string; name: string };
  command: string;
  minutes: number;
  repository: string;
  worktree: string;
  at: number;
  watcher?: string;
};

const ExecDoc = defineDoc<{ execs: StoredExec[] }>({
  kind: 'durable.run-exec',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ execs: [] }),
});

export type ExecInput = { conversation: string; id: string };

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

const snapshotWork = async (worktree: string, ref: string, temp: string) => {
  const folder = await mkdtemp(join(temp, 'visor-run-index-'));

  try {
    const commit = await commitWork(worktree, join(folder, 'index'));
    const stored = commit && (await git(['-C', worktree, 'update-ref', ref, commit]));

    if (!stored || stored.code !== 0) throw new WorkflowControlError('unavailable', UNTAKEN);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

const dropWork = (exec: StoredExec) =>
  git(['-C', exec.worktree, 'update-ref', '-d', execRef(exec.id)]);

export type ExecDependencies = {
  peers: Peers;
  temp: string;
  watch: (tx: Tx, input: ExecInput) => Promise<string | undefined>;
};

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

  const found = dependencies.peers.other(args.instance);

  if (!found) throw new Error(`${args.instance} isn't another linked instance.`);

  const instance = { url: found.url, name: found.name };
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
    at: Date.now(),
  };

  await snapshotWork(worktree, execRef(exec.id), dependencies.temp);
  await api
    .commit(async (tx) => {
      const watcher = await dependencies.watch(tx, { conversation: item.key, id: exec.id });

      (await tx.doc(ExecDoc, api.conversationId)).execs.push({
        ...exec,
        ...(watcher ? { watcher } : {}),
      });
    }, context)
    .catch(async (error: unknown) => {
      await dropWork(exec);

      throw error;
    });

  return `Sent this conversation's work, uncommitted changes included, to ${instance.name} to run \`${args.command}\`. Its exit code and the end of its output come back here when it finishes.`;
};

type ExecWatchDependencies = {
  peers: Peers;
  harness: () => Harness;
  conversationFor: (key: string) => Promise<Conversation>;
  pollMs?: number;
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
    if (error instanceof WorkflowControlError && error.code === 'invalid-request') {
      return { refused: `${name} turned it away. It may need updating to run commands.` };
    }

    return { away: `${name} didn't answer.` };
  }
};

const settles = (answer: LinkedRunExecReply | { away: string }): answer is Outcome =>
  !('state' in answer && answer.state === 'working');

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

const storedExec = async (
  dependencies: ExecWatchDependencies,
  input: ExecInput,
  context: Context,
) => {
  const conversation = await dependencies
    .conversationFor(input.conversation)
    .catch((error: unknown) => {
      if (error instanceof RequestError && error.code === 'not-found') return undefined;

      throw error;
    });

  const execs =
    conversation &&
    (await dependencies.harness().snapshot(ExecDoc, conversation.id, context))?.execs;

  const exec = execs?.find((each) => each.id === input.id);

  return conversation && exec ? { conversation, exec } : undefined;
};

const forget = (conversation: Conversation, exec: StoredExec, context: Context) =>
  conversation.commit(async (tx) => {
    const doc = await tx.doc(ExecDoc, conversation.id);

    doc.execs = doc.execs.filter((each) => each.id !== exec.id);
  }, context);

const settle = async (
  conversation: Conversation,
  exec: StoredExec,
  outcome: Outcome,
  context: Context,
) => {
  await conversation.submit(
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
  await forget(conversation, exec, context);
};

export const createExecWatchTask = (dependencies: ExecWatchDependencies) => {
  const poll = dependencies.pollMs ?? 5000;

  return defineTask<ExecInput, { phase: 'send' | 'wait' }, string>({
    name: 'durable.run-exec',
    version: 1,
    initial: () => ({ phase: 'send' }),
    phases: {
      send: async (task, runtime, context) => {
        const found = await storedExec(dependencies, task.input, context);

        const answer =
          found &&
          (await asked(dependencies.peers, found.exec, {
            action: 'start',
            origin: task.input.conversation,
            exec: found.exec.id,
            repository: found.exec.repository,
            command: found.exec.command,
            minutes: found.exec.minutes,
          }));

        if (found && answer && settles(answer)) {
          await settle(found.conversation, found.exec, answer, context);
        }

        return runtime.commit(
          () =>
            answer && !settles(answer)
              ? ({ status: 'running', checkpoint: { phase: 'wait' } } as const)
              : ({
                  status: 'terminal',
                  outcome: { status: 'completed', result: 'settled' },
                } as const),
          context,
        );
      },
      wait: async (task, runtime, context) => {
        const found = await storedExec(dependencies, task.input, context);

        const answer =
          found &&
          (await asked(dependencies.peers, found.exec, {
            action: 'look',
            origin: task.input.conversation,
            exec: found.exec.id,
          }));

        const expired =
          found && runtime.now() > found.exec.at + found.exec.minutes * 60_000 + EXEC_KEEP_MS;

        const waiting = answer && (!settles(answer) || ('away' in answer && !expired));

        if (found && answer && settles(answer) && !waiting) {
          await settle(found.conversation, found.exec, answer, context);
        }

        return waiting
          ? runtime.sleepUntil(runtime.now() + poll, { phase: 'wait' }, context)
          : runtime.commit(
              () =>
                ({
                  status: 'terminal',
                  outcome: { status: 'completed', result: 'settled' },
                }) as const,
              context,
            );
      },
    },
    abort: async (task, runtime, context) => {
      const found = await storedExec(dependencies, task.input, context);

      if (found) await dropWork(found.exec);

      return abortTask(task, runtime, context);
    },
  });
};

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
  const harness = dependencies.harness();
  const board = await harness.snapshot(BoardDoc, dependencies.root().id, dependencies.context);
  const id = ticketId(board, request.origin);
  const execs = id && (await harness.snapshot(ExecDoc, id, dependencies.context))?.execs;
  const exec = execs && execs.find((each) => each.id === request.run);

  if (!exec || exec.instance.url !== caller.url) {
    return json(404, { error: `That isn't work sent to ${caller.name}.` });
  }

  if (exec.repository !== request.repository) {
    return json(409, { error: 'That work is in another repository.' });
  }

  return bundleReply(exec.worktree, execRef(exec.id), Boolean(request.full), dependencies.temp);
};
