import { randomUUID } from 'node:crypto';

import type { TaskId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { nextRun } from '@visor/shared/cron-schedule';
import {
  type CronEdit,
  type CronEnabled,
  type CronInput,
  CronInputSchema,
} from '@visor/shared/crons';
import { WorkflowControlError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import type { AutomaticRunGate } from '@/server/automation/gate';
import { projectFolders } from '@/server/chats/projects';
import { requireProject } from '@/server/repositories/repositories';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { startBackgroundTask } from '@/server/runtime/harness';
import { reviveCutOff } from '@/server/runtime/revive';

import {
  CronsDoc,
  hasCronContext,
  publicCron,
  recordRun,
  requireCron,
  runChat,
  type StoredCron,
} from './documents';
import { type CronTask, type CronTaskDependencies, type StartCronChat, startRun } from './task';

const logger = getLogger(['visor', 'crons', 'actions']);

type CronActionOptions = FeatureContext & {
  task: CronTask;
  startChat: StartCronChat;
  owner?: OwnerPrincipal;
  /** The Harness clock, so schedules and the task that waits for them agree. */
  now: () => number;
  chatState: CronTaskDependencies['chatState'];
  /** What holds automatic runs back: the owner's pause switch and the day's spend cap. */
  gate?: AutomaticRunGate;
};

/** `unattended` is a chat nobody started by hand: a cron's, the heartbeat's or one they started. */
type CronCaller = { sandboxed: boolean; unattended?: boolean };

const requireSandboxCron = (
  cron: Pick<CronInput, 'sandboxed' | 'context'>,
  caller?: CronCaller,
) => {
  if (!caller?.sandboxed) return;

  if (hasCronContext(cron.context)) {
    throw new WorkflowControlError(
      'invalid-request',
      'Sandboxed conversations cannot manage or run crons with linked private context.',
    );
  }

  if (!cron.sandboxed) {
    throw new WorkflowControlError(
      'invalid-request',
      'Sandboxed conversations cannot enable or run an unsandboxed cron.',
    );
  }
};

const checkProject = async (options: CronActionOptions, input: CronInput) => {
  if (input.project)
    requireProject(
      await projectFolders(options.harness(), options.root(), options.context),
      input.project,
    );
};

// Each change gets a fresh task for its revision; the one it replaces is aborted after commit.
const schedule = async (options: CronActionOptions, tx: Tx, cron: StoredCron) => {
  const replaced = cron.task;

  delete cron.task;
  delete cron.nextRunAt;

  if (!cron.enabled) return replaced;

  const next = nextRun(cron.schedule, cron.timeZone, new Date(options.now()));

  if (!next) throw new WorkflowControlError('invalid-request', 'Pick a time in the future.');

  cron.task = await startBackgroundTask(tx, options.task, {
    id: cron.id,
    revision: cron.revision,
    at: next.getTime(),
  });
  cron.nextRunAt = next.toISOString();

  return replaced;
};

const retire = async (options: CronActionOptions, task: TaskId | undefined) => {
  if (task)
    await options
      .harness()
      .abortTask(task, options.context)
      .catch(() => {
        logger.warning('The cron task could not be cancelled.');
      });
};

const change = async (
  options: CronActionOptions,
  id: string,
  revision: number | undefined,
  update: (cron: StoredCron) => void,
) => {
  const root = options.root();

  const { cron, replaced } = await root.commit(async (tx) => {
    const stored = requireCron((await tx.doc(CronsDoc, root.id)).crons[id], revision);

    update(stored);
    stored.revision++;
    stored.updatedAt = new Date(options.now()).toISOString();

    const replaced = await schedule(options, tx, stored);

    return { cron: publicCron(stored), replaced };
  }, options.context);

  await retire(options, replaced);

  return cron;
};

const createCron = async (
  options: CronActionOptions,
  input: CronInput,
  owner?: OwnerPrincipal,
  caller?: CronCaller,
) => {
  const principal = ownerOf(options, 'Sign in to manage crons.', owner);
  const root = options.root();

  requireSandboxCron(input, caller);
  await checkProject(options, input);

  return root.commit(async (tx) => {
    const now = new Date(options.now()).toISOString();

    const cron: StoredCron = {
      ...input,
      id: `cron-${randomUUID()}`,
      revision: 0,
      owner: { ...principal },
      createdAt: now,
      updatedAt: now,
      runs: [],
    };

    await schedule(options, tx, cron);
    (await tx.doc(CronsDoc, root.id)).crons[cron.id] = cron;

    return publicCron(cron);
  }, options.context);
};

const editCron = async (
  options: CronActionOptions,
  id: string,
  { revision, ...input }: CronEdit,
  caller?: CronCaller,
) => {
  requireSandboxCron(input, caller);

  // A project that's gone stays until it's changed, so the rest of the cron can still be edited.
  const current = (await options.harness().snapshot(CronsDoc, options.root().id, options.context))
    ?.crons[id];

  if (input.project !== current?.project) await checkProject(options, input);

  return change(options, id, revision, (cron) => {
    requireSandboxCron({ ...cron, sandboxed: input.sandboxed }, caller);

    // A continued chat keeps the project and sandbox it started with, so the next run starts anew.
    if (cron.project !== input.project || Boolean(cron.sandboxed) !== Boolean(input.sandboxed))
      delete cron.last;

    // An edit sends the whole cron, so a field it leaves out was turned off.
    for (const key of Object.keys(CronInputSchema.shape))
      if (!(key in input)) Reflect.deleteProperty(cron, key);

    Object.assign(cron, input);
  });
};

// Run now starts a chat, or continues the one the cron reuses, at once and leaves the schedule alone.
const runCron = async (options: CronActionOptions, id: string, caller?: CronCaller) => {
  const root = options.root();

  const cron = requireCron(
    (await options.harness().snapshot(CronsDoc, root.id, options.context))?.crons[id],
  );

  requireSandboxCron(cron, caller);

  // Run now is the owner's to press. From a chat nobody started, it is one more automatic run, so
  // the pause switch and the spend cap hold it like any other.
  const held = caller?.unattended ? await options.gate?.(`the ${cron.name} cron`) : undefined;

  if (held) throw new WorkflowControlError('unavailable', held);

  const at = new Date(options.now()).toISOString();
  const { chat, day, follow } = await runChat(cron, at, newChatKey(), options.chatState);
  const run = await startRun(options.startChat, cron, chat, { at, manual: true, follow });

  return root.commit(async (tx) => {
    const stored = requireCron((await tx.doc(CronsDoc, root.id)).crons[id]);

    recordRun(stored, run, day);

    return publicCron(stored);
  }, options.context);
};

const deleteCron = async (options: CronActionOptions, id: string, caller?: CronCaller) => {
  const root = options.root();

  const replaced = await root.commit(async (tx) => {
    const crons = (await tx.doc(CronsDoc, root.id)).crons;
    const cron = requireCron(crons[id]);

    // What a sandboxed conversation couldn't have made or run, it can't take away either.
    if (caller?.sandboxed && (!cron.sandboxed || hasCronContext(cron.context)))
      throw new WorkflowControlError(
        'invalid-request',
        'Sandboxed conversations can delete only sandboxed crons without linked private context.',
      );

    delete crons[id];

    return cron.task;
  }, options.context);

  await retire(options, replaced);

  return { deleted: true };
};

const reviveCrons = async (options: CronActionOptions) => {
  const root = options.root();

  await root.commit(async (tx) => {
    for (const cron of Object.values((await tx.doc(CronsDoc, root.id)).crons)) {
      if (cron.enabled && nextRun(cron.schedule, cron.timeZone, new Date(options.now())))
        await reviveCutOff(tx, cron.task, () => schedule(options, tx, cron));
    }
  }, options.context);
};

// Oldest first, the order they were made in.
const listCrons = async (options: CronActionOptions) =>
  Object.values(
    (await options.harness().snapshot(CronsDoc, options.root().id, options.context))?.crons ?? {},
  )
    .map(publicCron)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

// A run scheduled once from an event follows it when it moves; `move` says where, or nowhere.
const followEvent = async (
  options: CronActionOptions,
  tx: Tx,
  eventId: string,
  move: (at: string, timeZone: string) => string | undefined,
) => {
  const { crons } = await tx.doc(CronsDoc, options.root().id);

  const replaced = await Promise.all(
    Object.values(crons).map(async (cron) => {
      if (cron.schedule.kind !== 'once' || !cron.context?.eventIds?.includes(eventId)) return;

      const at = move(cron.schedule.at, cron.timeZone);

      if (!at) return;

      cron.schedule = { kind: 'once', at };
      cron.revision++;
      cron.updatedAt = new Date(options.now()).toISOString();

      return schedule(options, tx, cron);
    }),
  );

  return async () => {
    await Promise.all(replaced.map((task) => retire(options, task)));
  };
};

export const createCronActions = (options: CronActionOptions) => ({
  listCrons: () => listCrons(options),
  createCron: (input: CronInput, owner?: OwnerPrincipal, caller?: CronCaller) =>
    createCron(options, input, owner, caller),
  editCron: (id: string, edit: CronEdit, caller?: CronCaller) =>
    editCron(options, id, edit, caller),
  setCronEnabled: (id: string, { enabled }: CronEnabled, caller?: CronCaller) =>
    change(options, id, undefined, (cron) => {
      if (enabled) requireSandboxCron(cron, caller);

      cron.enabled = enabled;
    }),
  runCron: (id: string, caller?: CronCaller) => runCron(options, id, caller),
  deleteCron: (id: string, caller?: CronCaller) => deleteCron(options, id, caller),
  reviveCrons: () => reviveCrons(options),
  followEvent: (
    tx: Tx,
    eventId: string,
    move: (at: string, timeZone: string) => string | undefined,
  ) => followEvent(options, tx, eventId, move),
});

export type CronActions = ReturnType<typeof createCronActions>;
