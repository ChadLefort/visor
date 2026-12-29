import { randomUUID } from 'node:crypto';

import type { TaskId, Tx } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { nextRun, nextRuns, UPCOMING_RUNS } from '@visor/shared/crons/cron-schedule';
import { CronInputSchema } from '@visor/shared/crons/crons';
import type { CronEdit, CronEnabled, CronInput, CronPreview } from '@visor/shared/crons/crons';
import type { ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import type { AutomaticRunGate } from '~/server/automation/gate';
import { projectDirectories, projectVmOf } from '~/server/chats/projects';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { startBackgroundTask } from '~/server/runtime/harness';
import { reviveCutOff } from '~/server/runtime/revive';
import type { Scripts } from '~/server/scripts/scripts';

import { CronsDoc, publicCron, publicCrons, recordRun, requireCron, runChat } from './documents';
import type { StoredCron } from './documents';
import { startRun } from './task';
import type { CronTask, CronTaskDependencies, StartCronChat } from './task';

const logger = getLogger(['visor', 'crons', 'actions']);

type CronActionOptions = FeatureContext & {
  task: CronTask;
  startChat: StartCronChat;
  owner?: OwnerPrincipal;
  now: () => number;
  chatState: CronTaskDependencies['chatState'];
  gate?: AutomaticRunGate;
  scripts: Pick<Scripts, 'list'>;
  requireModelForVm: (model: ModelChoice | undefined) => Promise<void>;
};

// oxlint-disable-next-line visor/comments -- which chats Visor starts by itself
/** `unattended` is a chat nobody started by hand: a cron's, the heartbeat's, the memory review's or one they started. */
type CronCaller = { sandboxed: boolean; unattended?: boolean; ownerReplied?: boolean };

const refuseSandboxed = (caller?: CronCaller) => {
  if (!caller?.sandboxed) return;

  throw new RequestError(
    'invalid-request',
    'A sandboxed conversation can only list crons and turn them off, because a cron reaches more than it can.',
  );
};

const checkProject = async (options: CronActionOptions, input: CronInput) => {
  if (!input.project) return;

  const projects = await projectDirectories(options.harness(), options.root(), options.context);

  if (projects.includes(input.project)) return;

  throw new RequestError(
    'invalid-request',
    projects.length
      ? `Choose one of your projects: ${projects.join(', ')}.`
      : 'There are no projects yet.',
  );
};

const checkScript = async ({ scripts }: CronActionOptions, { script }: CronInput) => {
  if (!script) return;

  const names = await scripts.list();

  if (names.includes(script)) return;

  throw new RequestError(
    'invalid-request',
    `There's no script called ${script}. ${names.length ? `The scripts are ${names.join(', ')}.` : 'The scripts folder is empty.'}`,
  );
};

const startsInVm = async (options: CronActionOptions, { inVm, project }: CronInput) =>
  inVm ??
  (project !== undefined &&
    (await projectVmOf(options.harness(), options.root(), options.context, project)) !== undefined);

const schedule = async (options: CronActionOptions, tx: Tx, cron: StoredCron) => {
  const replaced = cron.task;

  delete cron.task;
  delete cron.nextRunAt;

  if (!cron.enabled) return replaced;

  const next = nextRun(cron.schedule, cron.timeZone, new Date(options.now()));

  if (!next) throw new RequestError('invalid-request', 'Pick a time in the future.');

  cron.task = await startBackgroundTask(tx, options.task, {
    id: cron.id,
    revision: cron.revision,
    at: next.getTime(),
  });
  cron.nextRunAt = next.toISOString();

  return replaced;
};

const retire = async (options: CronActionOptions, task: TaskId | undefined) => {
  if (task) {
    await options
      .harness()
      .abortTask(task, options.context)
      .catch(() => {
        logger.warning('The cron task could not be cancelled.');
      });
  }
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

  refuseSandboxed(caller);
  await checkProject(options, input);
  await checkScript(options, input);

  const inVm = await startsInVm(options, input);

  if (inVm) await options.requireModelForVm(input.model);

  return root.commit(async (tx) => {
    const now = new Date(options.now()).toISOString();

    const cron: StoredCron = {
      ...input,
      inVm,
      id: `cron-${randomUUID()}`,
      revision: 0,
      owner: { ...principal },
      createdAt: now,
      updatedAt: now,
      runs: [],
      ...(caller && !caller.ownerReplied ? { unaskedPrompt: true as const } : {}),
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
  refuseSandboxed(caller);

  // A project that's gone stays until it's changed, so the rest of the cron can still be edited.
  const current = (await options.harness().snapshot(CronsDoc, options.root().id, options.context))
    ?.crons[id];

  if (input.project !== current?.project) await checkProject(options, input);

  if (input.script !== current?.script) await checkScript(options, input);

  if (input.inVm ?? current?.inVm) await options.requireModelForVm(input.model);

  return change(options, id, revision, (cron) => {
    const next = { ...input, inVm: input.inVm ?? cron.inVm ?? false };

    if (cron.project !== next.project || Boolean(cron.inVm) !== next.inVm) delete cron.last;

    const rewritten = cron.prompt !== next.prompt || cron.script !== next.script;

    if (!caller || (rewritten && caller.ownerReplied)) delete cron.unaskedPrompt;
    else if (rewritten) cron.unaskedPrompt = true;

    for (const key of Object.keys(CronInputSchema.shape)) {
      if (!(key in next)) Reflect.deleteProperty(cron, key);
    }

    Object.assign(cron, next);
  });
};

const startByHand = async (options: CronActionOptions, cron: StoredCron) => {
  const root = options.root();
  const { id } = cron;
  const at = new Date(options.now()).toISOString();
  const { chat, day, follow } = await runChat(cron, at, newChatKey(), options.chatState);
  const run = await startRun(options.startChat, cron, chat, { at, manual: true, follow });

  return root.commit(async (tx) => {
    const stored = requireCron((await tx.doc(CronsDoc, root.id)).crons[id]);

    recordRun(stored, run, day);

    return publicCron(stored);
  }, options.context);
};

type Starting = Map<string, ReturnType<typeof startByHand>>;

const runCron = async (
  options: CronActionOptions,
  starting: Starting,
  id: string,
  caller?: CronCaller,
) => {
  refuseSandboxed(caller);

  const root = options.root();

  const cron = requireCron(
    (await options.harness().snapshot(CronsDoc, root.id, options.context))?.crons[id],
  );

  const { name } = publicCron(cron);

  const held = caller?.unattended ? await options.gate?.(`the ${name} cron`) : undefined;

  if (held) throw new RequestError('unavailable', held);

  const joined = starting.get(id);

  if (joined) return joined;

  const started = startByHand(options, cron).finally(() => starting.delete(id));

  starting.set(id, started);

  return started;
};

const deleteCron = async (options: CronActionOptions, id: string, caller?: CronCaller) => {
  refuseSandboxed(caller);

  const root = options.root();

  const replaced = await root.commit(async (tx) => {
    const crons = (await tx.doc(CronsDoc, root.id)).crons;
    const cron = requireCron(crons[id]);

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
      if (cron.enabled && nextRun(cron.schedule, cron.timeZone, new Date(options.now()))) {
        await reviveCutOff(tx, cron.task, () => schedule(options, tx, cron));
      }
    }
  }, options.context);
};

const listCrons = async (options: CronActionOptions) =>
  publicCrons(
    Object.values(
      (await options.harness().snapshot(CronsDoc, options.root().id, options.context))?.crons ?? {},
    ),
  ).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

export type PastRun = 'refuse' | 'keep';

const followEvent = async (
  options: CronActionOptions,
  tx: Tx,
  eventId: string,
  move: (at: string, timeZone: string) => string | undefined,
  pastRun: PastRun,
) => {
  const { crons } = await tx.doc(CronsDoc, options.root().id);

  const replaced = await Promise.all(
    Object.values(crons).map(async (cron) => {
      if (cron.schedule.kind !== 'once' || !cron.context?.eventIds?.includes(eventId)) return;

      const at = move(cron.schedule.at, cron.timeZone);

      if (!at) return;

      const moved = { kind: 'once' as const, at };

      if (cron.enabled && !nextRun(moved, cron.timeZone, new Date(options.now()))) {
        if (pastRun === 'keep') {
          logger.warning(
            'Cron {id} keeps its time, because following its event would put it in the past.',
            { id: cron.id },
          );

          return;
        }

        throw new RequestError(
          'invalid-request',
          `The "${cron.name}" cron follows this event and would land in the past. Change or turn off that cron first.`,
        );
      }

      cron.schedule = moved;
      cron.revision++;
      cron.updatedAt = new Date(options.now()).toISOString();

      return schedule(options, tx, cron);
    }),
  );

  return async () => {
    await Promise.all(replaced.map((task) => retire(options, task)));
  };
};

export const createCronActions = (options: CronActionOptions) => {
  const starting: Starting = new Map();

  return {
    listCrons: () => listCrons(options),
    createCron: (input: CronInput, owner?: OwnerPrincipal, caller?: CronCaller) =>
      createCron(options, input, owner, caller),
    editCron: (id: string, edit: CronEdit, caller?: CronCaller) =>
      editCron(options, id, edit, caller),
    setCronEnabled: (id: string, { enabled }: CronEnabled, caller?: CronCaller) =>
      change(options, id, undefined, (cron) => {
        if (enabled) refuseSandboxed(caller);

        cron.enabled = enabled;
      }),
    runCron: (id: string, caller?: CronCaller) => runCron(options, starting, id, caller),
    deleteCron: (id: string, caller?: CronCaller) => deleteCron(options, id, caller),
    reviveCrons: () => reviveCrons(options),
    previewCron: ({ schedule, timeZone }: CronPreview) =>
      nextRuns(schedule, timeZone, new Date(options.now()), UPCOMING_RUNS).map((run) =>
        run.toISOString(),
      ),
    followEvent: (
      tx: Tx,
      eventId: string,
      move: (at: string, timeZone: string) => string | undefined,
      pastRun: PastRun,
    ) => followEvent(options, tx, eventId, move, pastRun),
  };
};

export type CronActions = ReturnType<typeof createCronActions>;
