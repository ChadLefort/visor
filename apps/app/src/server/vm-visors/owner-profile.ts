import { getLogger } from '@logtape/logtape';
import type { PortRange } from '@visor/shared/network';

import type { GivenDefinitions } from '~/server/instructions/given-definitions';
import type { MemoryGiving } from '~/server/memory/giving';
import type { SettingsRepository } from '~/server/settings/repository';
import { skillsToGive } from '~/server/skills/given-skills';
import type { OutsideWork } from '~/server/vm-outside/outside';

import type { VmChatList } from './chat-list';
import type { Guest } from './guest';
import { giveChanged, giveInstructions, giveModels, giveSettings } from './guest-profile';
import type { ClaudeModels } from './guest-profile';
import { GUEST_COUNCILS_PATH, GUEST_PLACES_PATH, GUEST_SUBAGENTS_PATH } from './guest-route';
import { createOwnerMemory } from './owner-memory';
import type { MemoryProject } from './owner-memory';

const logger = getLogger(['visor', 'vm-visors']);

type Request = Guest['request'];

export type OwnerSources = {
  claudeModels: ClaudeModels;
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

export const createOwnerProfile = (options: Options) => {
  const { profile, claudeModels, settings, subagents, councils, outside } = options;
  const memory = createOwnerMemory(options);
  const inTurn = createTurns();
  const connected = new Map<string, Request>();

  const giveMemory = (vm: string, request: Request) => inTurn(vm, () => memory.give(vm, request));

  const giveOwnersSettings = (vm: string, request: Request, ports?: PortRange) =>
    inTurn(vm, async () => giveSettings(request, (await settings.read()).settings, ports));

  const givePlaces = (vm: string, request: Request) =>
    inTurn(vm, async () => {
      await outside.ready();
      await giveChanged(request, GUEST_PLACES_PATH, { places: outside.placesFor(vm) });
    });

  const giveDefinitions = async (request: Request) => {
    await giveChanged(request, GUEST_SUBAGENTS_PATH, await subagents());
    await giveChanged(request, GUEST_COUNCILS_PATH, await councils());
  };

  const passOn = (vm: string, request: Request, give: typeof giveMemory) => {
    give(vm, request).catch((error: unknown) => {
      logger.warning('Couldn’t pass a change on to the VM at {vm}: {error}', { vm, error });
    });
  };

  const toConnected = (give: typeof giveMemory) => {
    for (const [vm, request] of connected) passOn(vm, request, give);
  };

  const stops = [
    options.memory.watch(() => toConnected(giveMemory)),
    settings.watch(() => toConnected(giveOwnersSettings)),
  ];

  return {
    skills: async () => skillsToGive((await settings.read()).settings.skillsRoot),
    atConnect: async (vm: string, request: Request, ports: PortRange) => {
      await giveOwnersSettings(vm, request, ports);
      await givePlaces(vm, request);
      await giveInstructions(request, profile);
      await giveModels(request, claudeModels);
      await giveDefinitions(request);
      await giveMemory(vm, request);
    },
    beforeChat: async (vm: string, request: Request) => {
      await giveModels(request, claudeModels);
      await giveDefinitions(request);
      await giveMemory(vm, request);
    },
    follow: (vm: string, request: Request) => {
      connected.set(vm, request);
      passOn(vm, request, giveOwnersSettings);
      passOn(vm, request, giveMemory);
      passOn(vm, request, givePlaces);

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
