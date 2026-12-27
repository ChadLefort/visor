import type { HeartbeatInput, HeartbeatSettings } from '@visor/shared/crons/heartbeat';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { checkChosenModel } from '~/server/chats/chosen-model';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { startBackgroundTask } from '~/server/runtime/harness';
import { reviveCutOff } from '~/server/runtime/revive';

import { HeartbeatDoc, heartbeatHistory, heartbeatSettings, publicHeartbeat } from './documents';
import type { HeartbeatTask } from './task';
import { currentWindow, nextWindowStart } from './windows';

type HeartbeatServiceOptions = FeatureContext & {
  task: HeartbeatTask;
  checkModel: (model: AgentSettings) => Promise<AgentSettings>;
  owner?: OwnerPrincipal;
  now: () => number;
};

const OWNER_REQUIRED = 'Sign in to set up the heartbeat.';

const checkedModel = async (options: HeartbeatServiceOptions, settings: HeartbeatSettings) => {
  if (!settings.model) return settings;

  return { ...settings, model: await checkChosenModel(options.checkModel, settings.model) };
};

const firstCheck = (now: number, settings: HeartbeatSettings) =>
  currentWindow(now, settings) ? now : nextWindowStart(now, settings);

// Each save gets a fresh task for its revision. The one it replaces isn't aborted: one waiting for
// the model still delivers its answer, and one asleep retires when it wakes to a newer revision.
const save = async (options: HeartbeatServiceOptions, input: HeartbeatInput) => {
  const owner = ownerOf(options, OWNER_REQUIRED);
  const settings = await checkedModel(options, heartbeatSettings(input));
  const root = options.root();

  return root.commit(async (tx) => {
    const state = await tx.doc(HeartbeatDoc, root.id);
    const at = settings.enabled ? firstCheck(options.now(), settings) : undefined;

    state.settings = settings;
    state.revision++;
    state.owner = { ...owner };
    state.nextAt = at;
    state.task =
      at === undefined
        ? undefined
        : await startBackgroundTask(tx, options.task, { revision: state.revision, at });

    return publicHeartbeat(state, options.now());
  }, options.context);
};

const check = async (options: HeartbeatServiceOptions) => {
  const owner = ownerOf(options, OWNER_REQUIRED);
  const root = options.root();

  return root.commit(async (tx) => {
    const state = await tx.doc(HeartbeatDoc, root.id);

    if (!state.settings) {
      throw new RequestError('invalid-request', 'Save the heartbeat settings first.');
    }

    state.revision++;
    state.owner = { ...owner };
    state.task = await startBackgroundTask(tx, options.task, {
      revision: state.revision,
      at: options.now(),
      force: true,
    });

    return publicHeartbeat(state, options.now());
  }, options.context);
};

const revive = async (options: HeartbeatServiceOptions) => {
  const root = options.root();

  await root.commit(async (tx) => {
    const state = await tx.doc(HeartbeatDoc, root.id);
    const settings = state.settings;

    if (!settings?.enabled) return;

    await reviveCutOff(tx, state.task, async () => {
      const now = options.now();
      const at = state.nextAt && state.nextAt > now ? state.nextAt : firstCheck(now, settings);

      state.nextAt = at;
      state.task =
        at === undefined
          ? undefined
          : await startBackgroundTask(tx, options.task, { revision: state.revision, at });
    });
  }, options.context);
};

export const createHeartbeatService = (options: HeartbeatServiceOptions) => ({
  view: async () =>
    publicHeartbeat(
      await options.harness().snapshot(HeartbeatDoc, options.root().id, options.context),
      options.now(),
    ),
  history: async () =>
    heartbeatHistory(
      await options.harness().snapshot(HeartbeatDoc, options.root().id, options.context),
    ),
  save: (input: HeartbeatInput) => save(options, input),
  check: () => check(options),
  revive: () => revive(options),
});
