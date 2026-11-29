// A council that makes changes: each worker's worktree before it starts, and what each changed once
// it answered.
import { dirname, join } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { getLogger } from '@logtape/logtape';

import { worktreeFolderOf } from '~/server/chats/projects';
import { ItemDoc } from '~/server/workflow/documents';

import type { Runtime } from './coordinator';
import {
  CouncilDoc,
  findRun,
  readRun,
  type StoredCouncilRun,
  type StoredMember,
} from './documents';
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
      });

      made.push({ ...entry, base });
    } catch (error) {
      made.push({ ...entry, error: `Its worktree couldn't be made: ${(error as Error).message}` });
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

// Each worker's worktree is on its record before it's made, so a run stopped meanwhile removes it.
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

// Where the run's workers' worktrees go, beside the project's other worktrees, and its checkout.
const placeOf = async (
  dependencies: CouncilDependencies,
  runtime: Runtime,
  primary: string,
  context: Context,
) => {
  const item = (await runtime.snapshot(ItemDoc, runtime.conversationId, context))?.item;

  const folder = await worktreeFolderOf(
    dependencies.harness(),
    dependencies.root(),
    dependencies.context,
    item?.sourceRepo ?? dirname(primary),
  );

  return { folder, setupFrom: item?.sourceRepo ?? primary };
};

/**
 * Before a council that makes changes starts its workers, gives each its own worktree. A worker
 * whose worktree or dependencies fail fails on its own; the rest still start.
 */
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

  const { folder, setupFrom } = await placeOf(dependencies, runtime, primary, context);

  const planned = pending.map((index) => ({
    index,
    worktree: workerPath(folder, primary, run.id, run.members[index]?.number ?? index + 1),
  }));

  await register(runtime, runId, planned, context);

  const made = await makeWorktrees(dependencies, primary, planned, {
    setupFrom,
    scratch: run.patches ?? folder,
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
    logger.warning("A council worker's changes could not be read: {error}", {
      error: (error as Error).message,
    });

    return undefined;
  }
};

/** Once the workers settle, saves what each that answered changed, and counts it. */
export const measureWorkers = async (runtime: Runtime, runId: string, context: Context) => {
  const run = await readRun(runtime, runId, context);

  if (run.mode !== 'changes') return;

  const changes = await Promise.all(
    run.members.map((member) =>
      member.role === 'worker' && member.state === 'done' ? measured(run, member) : undefined,
    ),
  );

  await runtime.commit(async (tx) => {
    const stored = findRun((await tx.doc(CouncilDoc, runtime.conversationId)).runs, runId);

    for (const [index, change] of changes.entries())
      if (change && stored?.members[index]) Object.assign(stored.members[index], change);
  }, context);
};
