import { getLogger } from '@logtape/logtape';
import { ALL_PROJECTS_MEMORY } from '@visor/shared/agents/memory';
import type { Project } from '@visor/shared/projects/projects';
import { RequestError } from '@visor/shared/responses';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { keepValid } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { checkoutsOf, holderOf } from '~/server/chats/projects';
import { WaitingChangeSchema } from '~/server/memory/given';
import type { WaitingChange } from '~/server/memory/given';
import type { MemoryGiving, MemoryPlace } from '~/server/memory/giving';

import type { VmChatList } from './chat-list';
import type { Guest } from './guest';
import { giveChanged } from './guest-profile';
import { GUEST_MEMORY_PATH } from './guest-route';
import { cronsVmPath, vmMemoryPath } from './paths';
import { createSavedMap } from './saved';

const logger = getLogger(['visor', 'vm-visors', 'memory']);

export type MemoryProject = Pick<Project, 'path' | 'worktreeFolder' | 'memoryBudget'>;

type Options = {
  profile: string;
  list: Pick<VmChatList, 'chatsIn' | 'projectOf'>;
  projects: () => Promise<readonly MemoryProject[]>;
  memory: MemoryGiving;
};

const WaitingSchema = z.object({ waiting: z.array(z.unknown()) });

const refused = (error: unknown) =>
  error instanceof RequestError && error.code === 'invalid-request';

const placeOf = (
  { path, worktreeFolder, memoryBudget }: MemoryProject,
  at = path,
): MemoryPlace => ({
  id: path,
  folders: checkoutsOf(at, at === path ? worktreeFolder : undefined),
  ...(memoryBudget === undefined ? {} : { budget: memoryBudget }),
});

const projectAt = (projects: readonly MemoryProject[], place: string | undefined) => {
  const holder = holderOf(
    projects.map(({ path, worktreeFolder }) => ({
      path,
      folders: checkoutsOf(path, worktreeFolder),
    })),
    [place],
  );

  return projects.find(({ path }) => path === holder);
};

export const createOwnerMemory = ({ profile, list, projects, memory }: Options) => {
  const {
    entries: applied,
    loaded,
    save,
  } = createSavedMap(vmMemoryPath(profile), z.array(z.string()));

  const starting = new Map<string, string>();

  const placesOf = async (vm: string): Promise<MemoryPlace[]> => {
    if (vm === cronsVmPath(profile)) return [{ id: 'soul' }, { id: 'user' }, { id: 'memory' }];

    await list.chatsIn(vm);

    const all = await projects();
    const own = projectAt(all, list.projectOf(vm) ?? starting.get(vm));
    const project = own ?? all.find(({ path }) => path !== vm && vmHolds(path, vm));

    return [
      { id: ALL_PROJECTS_MEMORY },
      ...all.filter(({ path }) => vmHolds(vm, path)).map((held) => placeOf(held)),
      ...(project ? [placeOf(project, vm)] : []),
    ];
  };

  const give = async (vm: string, request: Guest['request']) => {
    await loaded;

    // oxlint-disable-next-line visor/comments -- the VM drops its own copy of every change listed as applied
    // Listed before the memories are read, so what they hold includes all of them.
    const done = [...(applied.get(vm) ?? [])];
    const memories = await memory.read(await placesOf(vm));

    await giveChanged(request, GUEST_MEMORY_PATH, { memories, applied: done });
  };

  const apply = async (vm: string, { change }: WaitingChange) => {
    try {
      if (change.id === 'soul' || !(await placesOf(vm)).some(({ id }) => id === change.id)) {
        throw new RequestError('invalid-request', 'The VM wasn’t given that memory.');
      }

      await memory.save(change);
    } catch (error) {
      if (!refused(error)) throw error;

      logger.warning('Refused a memory change from the VM at {vm}: {error}', { vm, error });
    }
  };

  const applyAll = async (vm: string, waiting: readonly WaitingChange[]) => {
    const before = applied.get(vm) ?? [];
    const done = before.filter((key) => waiting.some((each) => each.key === key));

    const keep = async () => {
      if (done.length) applied.set(vm, done);
      else applied.delete(vm);

      await save();
    };

    if (done.length !== before.length) await keep();

    for (const each of waiting) {
      if (done.includes(each.key)) continue;

      await apply(vm, each);
      done.push(each.key);
      await keep();
    }
  };

  return {
    give,
    startsFor: (vm: string, project: string) => {
      starting.set(vm, project);
    },
    heard: async (vm: string, request: Guest['request'], data: unknown) => {
      const { waiting } = z.parse(WaitingSchema, data);

      const changes = keepValid(waiting, WaitingChangeSchema, ({ problem }) => {
        logger.warning('Left out a memory change the VM at {vm} sent: {problem}', { vm, problem });
      });

      await loaded;
      await applyAll(vm, changes);

      if (changes.length) await give(vm, request);
    },
  };
};
