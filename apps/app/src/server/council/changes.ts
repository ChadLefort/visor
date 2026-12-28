import { dirname, join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { getLogger } from '@logtape/logtape';

import { worktreeDirectoryOf } from '~/server/chats/projects';
import { ItemDoc } from '~/server/workflow/documents';
import { sharesWithVm } from '~/server/workspaces/vm-worktrees';

import type { Runtime } from './coordinator';
import { CouncilDoc, findRun, readRun } from './documents';
import type { StoredCouncilRun, StoredMember } from './documents';
import type { CouncilDependencies } from './sources';
import { createWorkerWorktree, installDependencies, measureWorker, workerPath } from './worktrees';

const logger = getLogger(['visor', 'council']);

type Planned = { index: number; worktree: string };

type Made = Planned & { base?: string; error?: string };

type Place = { setupFrom: string; scratch: string; signal: AbortSignal };

// One at a time, since each changes the repository's shared Git files; then installs side by side.
const makeWorktrees = async (
  dependencies: CouncilDependencies,
  primary: string,
  planned: readonly Planned[],
  { setupFrom, scratch, signal }: Place,
) => {
  const { managedSetupFiles = [] } = await dependencies.readSettings();
  const install = dependencies.install ?? installDependencies;
  const made: Made[] = [];

  for (const entry of planned) {
    try {
      const base = await createWorkerWorktree({
        primary,
        path: entry.worktree,
        setupFrom,
        setupFiles: managedSetupFiles,
        scratch,
        passes: dependencies.pushPasses,
        inVm: await sharesWithVm(entry.worktree, dependencies.vms),
      });

      made.push({ ...entry, base });
    } catch (error) {
      made.push({
        ...entry,
        error: `Its worktree couldn't be made: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  return Promise.all(
    made.map(async (entry) =>
      entry.base && !(await install(entry.worktree, signal))
        ? { ...entry, error: "Its dependencies didn't install." }
        : entry,
    ),
  );
};

const register = (runtime: Runtime, runId: string, entries: readonly Made[], context: Context) =>
  runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

    for (const { index, worktree, base, error } of entries) {
      const member = stored?.members[index];

      if (!member) continue;

      member.worktree = worktree;

      if (base && !error) member.base = base;
      else if (error) Object.assign(member, { state: 'failed', error });
    }
  }, context);

const placeOf = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  primary: string,
  context: Context,
) => {
  const item = (await runtime.snapshot(ItemDoc, runtime.conversationId, context))?.item;

  const directory = await worktreeDirectoryOf(
    dependencies.harness(),
    dependencies.root(),
    dependencies.context,
    item?.sourceRepo ?? dirname(primary),
  );

  return { folder: directory, setupFrom: item?.sourceRepo ?? primary };
};

export const prepareWorktrees = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  runId: string,
  context: Context,
) => {
  const run = await readRun(runtime, runId, context);
  const { primary } = run;

  const pending = run.members.flatMap((member, index) =>
    member.role === 'worker' && member.state === 'waiting' && !member.base ? [index] : [],
  );

  if (run.mode !== 'changes' || !primary || !pending.length) return;

  const { folder: directory, setupFrom } = await placeOf(dependencies, runtime, primary, context);

  const planned = pending.map((index) => ({
    index,
    worktree: workerPath(directory, primary, run.id, run.members[index]?.number ?? index + 1),
  }));

  await register(runtime, runId, planned, context);

  const made = await makeWorktrees(dependencies, primary, planned, {
    setupFrom,
    scratch: run.patches ?? directory,
    signal: runtime.signal,
  });

  await register(runtime, runId, made, context);
};

const measured = async (run: StoredCouncilRun, member: StoredMember) => {
  if (!member.worktree || !member.base || !run.patches) return undefined;

  const patch = join(run.patches, `worker-${member.number}.patch`);

  try {
    return { patch, diff: await measureWorker(member.worktree, member.base, patch) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    logger.warning("A council worker's changes could not be read: {error}", { error: reason });

    return {
      state: 'failed' as const,
      unread: true as const,
      error: `Its changes couldn't be read, so they stay in ${member.worktree}: ${reason}`,
    };
  }
};

export const measureWorkers = async (runtime: Runtime, runId: string, context: Context) => {
  const run = await readRun(runtime, runId, context);

  if (run.mode !== 'changes') return;

  const changes = await Promise.all(
    run.members.map(async (member) =>
      member.role === 'worker' && member.state === 'done' ? measured(run, member) : undefined,
    ),
  );

  await runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

    for (const [index, change] of changes.entries()) {
      if (change && stored?.members[index]) Object.assign(stored.members[index], change);
    }
  }, context);
};
