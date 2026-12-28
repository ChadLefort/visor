import { getLogger } from '@logtape/logtape';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { parseModelReferenceParts } from '@visor/shared/models/model-preferences';
import type { PortRange } from '@visor/shared/network';
import type { SettingsValues } from '@visor/shared/settings/settings';

import type { GivenDefinitions } from '~/server/instructions/given-definitions';
import type { MemoryGiving } from '~/server/memory/giving';
import type { SettingsRepository } from '~/server/settings/repository';
import { skillsToGive } from '~/server/skills/given-skills';
import type { GivenModels } from '~/server/vm-models/offers';
import type { OutsideWork } from '~/server/vm-outside/outside';

import type { VmChatList } from './chat-list';
import type { Guest } from './guest';
import { giveChanged, giveInstructions, giveSettings } from './guest-profile';
import {
  GUEST_COUNCILS_PATH,
  GUEST_MODELS_PATH,
  GUEST_PLACES_PATH,
  GUEST_SUBAGENTS_PATH,
} from './guest-route';
import { createOwnerMemory } from './owner-memory';
import type { MemoryProject } from './owner-memory';

const logger = getLogger(['visor', 'vm-visors']);

type Request = Guest['request'];

export type OwnerSources = {
  models: {
    given: () => Promise<GivenModels | undefined>;
    refused: (model: { provider: string }) => string | undefined;
    requireRunnable: (model: ModelChoice | undefined) => Promise<void>;
    usual: () => Promise<AgentSettings | undefined>;
    watch: (changed: () => void) => () => void;
  };
  settings: Pick<SettingsRepository, 'read' | 'watch'>;
  subagents: () => Promise<GivenDefinitions>;
  councils: () => Promise<GivenDefinitions>;
  memory: MemoryGiving;
};

type Options = OwnerSources & {
  outside: Pick<OutsideWork, 'ready' | 'placesFor'>;
  profile: string;
  list: VmChatList;
  projects: () => Promise<readonly MemoryProject[]>;
};

const createTurns = () => {
  const last = new Map<string, Promise<unknown>>();

  return <T>(vm: string, work: () => Promise<T>) => {
    const next = (last.get(vm) ?? Promise.resolve()).catch(() => undefined).then(work);

    last.set(vm, next);

    return next;
  };
};

// oxlint-disable-next-line visor/comments -- a default can come from Pi's own settings, which a VM doesn't have
/**
 * The owner's settings with the model that a chat here starts on, unless a VM can't run that one.
 * While this computer can't tell which one that is, the VM keeps its own.
 */
const settingsInVm = async ({ models, settings }: Pick<OwnerSources, 'models' | 'settings'>) => {
  const known = await models.usual().then(
    (usual) => ({ usual: usual && !models.refused(usual) ? usual : undefined }),
    () => undefined,
  );

  const owners = (await settings.read()).settings;
  const commits = parseModelReferenceParts(owners.gitCommitModel);

  return ({ provider, model, thinkingLevel }: SettingsValues): SettingsValues => ({
    ...owners,
    ...(known
      ? {
          provider: known.usual?.provider,
          model: known.usual?.modelId,
          thinkingLevel: known.usual?.thinkingLevel,
        }
      : { provider, model, thinkingLevel }),
    ...(commits && models.refused(commits) ? { gitCommitModel: undefined } : {}),
  });
};

const giveDefinitions = async (
  request: Request,
  { subagents, councils }: Pick<OwnerSources, 'subagents' | 'councils'>,
) => {
  await giveChanged(request, GUEST_SUBAGENTS_PATH, await subagents());
  await giveChanged(request, GUEST_COUNCILS_PATH, await councils());
};

export const createOwnerProfile = (options: Options) => {
  const { profile, models, settings, outside } = options;
  const memory = createOwnerMemory(options);
  const inTurn = createTurns();
  const connected = new Map<string, Request>();

  const giveMemory = (vm: string, request: Request) => inTurn(vm, () => memory.give(vm, request));

  const giveOwnersSettings = (vm: string, request: Request, ports?: PortRange) =>
    inTurn(vm, async () => {
      await giveSettings(request, await settingsInVm(options), ports);
    });

  const giveModels = (vm: string, request: Request) =>
    inTurn(vm, async () => {
      const given = await models.given();

      if (given) await giveChanged(request, GUEST_MODELS_PATH, given);
    });

  const giveModelsAndDefault = async (vm: string, request: Request) => {
    await giveModels(vm, request);
    await giveOwnersSettings(vm, request);
  };

  const givePlaces = (vm: string, request: Request) =>
    inTurn(vm, async () => {
      await outside.ready();
      await giveChanged(request, GUEST_PLACES_PATH, { places: outside.placesFor(vm) });
    });

  const passOn = (vm: string, request: Request, give: typeof giveMemory) =>
    give(vm, request).catch((error: unknown) => {
      logger.warning('Couldn’t pass a change on to the VM at {vm}: {error}', { vm, error });
    });

  const toConnected = (give: typeof giveMemory) => {
    for (const [vm, request] of connected) void passOn(vm, request, give);
  };

  const stops = [
    options.memory.watch(() => toConnected(giveMemory)),
    settings.watch(() => toConnected(giveOwnersSettings)),
    models.watch(() => toConnected(giveModelsAndDefault)),
  ];

  return {
    skills: async () => skillsToGive((await settings.read()).settings.skillsRoot),
    atConnect: async (vm: string, request: Request, ports: PortRange) => {
      await giveModels(vm, request);
      await giveOwnersSettings(vm, request, ports);
      await givePlaces(vm, request);
      await giveInstructions(request, profile);
      await giveDefinitions(request, options);
      await giveMemory(vm, request);
    },
    beforeChat: async (vm: string, request: Request) => {
      await giveModels(vm, request);
      await giveDefinitions(request, options);
      await giveMemory(vm, request);
    },
    beforeMessage: async (vm: string) => {
      const request = connected.get(vm);

      if (request) await passOn(vm, request, giveModels);
    },
    follow: (vm: string, request: Request) => {
      connected.set(vm, request);
      void passOn(vm, request, giveModelsAndDefault);
      void passOn(vm, request, giveMemory);
      void passOn(vm, request, givePlaces);

      return () => {
        if (connected.get(vm) === request) connected.delete(vm);
      };
    },
    placesChanged: () => toConnected(givePlaces),
    heardMemory: (vm: string, request: Request, data: unknown) =>
      inTurn(vm, () => memory.heard(vm, request, data)).catch((error: unknown) => {
        logger.warning('Couldn’t save the memory changes of the VM at {vm}: {error}', {
          vm,
          error,
        });
      }),
    close: () => {
      for (const stop of stops) stop();
    },
  };
};

export type OwnerProfile = ReturnType<typeof createOwnerProfile>;
