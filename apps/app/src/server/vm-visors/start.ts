import { getLogger } from '@logtape/logtape';
import type { NewChatInput } from '@visor/shared/chats/chats';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import { TicketSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { NEW_VM, vmSetupKey } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';

import { answerOf } from './answers';
import type { VmChatList } from './chat-list';
import { filesThere } from './files';
import type { SentFiles } from './files';
import type { Guest } from './guest';
import type { Guests } from './guests';
import type { MadeWorktree, MadeWorktrees } from './made-worktrees';

// oxlint-disable-next-line visor/comments -- pi-claude-code's id for whichever model that Claude Code defaults to
// A VM's Claude Code can be older than this computer's, and always has this one.
const CLAUDE_DEFAULT = { provider: 'claude-code', id: 'default' };

const agentIn = (
  { models }: Pick<z.infer<typeof ModelCatalogSchema>, 'models'>,
  wanted: NewChatInput['agent'],
): NewChatInput['agent'] => {
  const has = (provider: string, id: string) =>
    models.find((model) => model.provider === provider && model.id === id);

  if (wanted && has(wanted.provider, wanted.modelId)) return wanted;

  const usual = has(CLAUDE_DEFAULT.provider, CLAUDE_DEFAULT.id);

  if (!usual) return wanted;

  const levels = usual.thinkingLevels;
  const thinkingLevel = levels.find((level) => level === wanted?.thinkingLevel) ?? levels[0];

  return thinkingLevel && { provider: usual.provider, modelId: usual.id, thinkingLevel };
};

const post = async (guest: Guest, path: string, body: unknown) => {
  const response = await guest.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  return answerOf(response);
};

const begin = async (guest: Guest, input: Omit<NewChatInput, 'vm'>, uploads: SentFiles) => {
  if (input.folder) await post(guest, '/api/projects', { paths: [input.folder] });

  const catalog = z.parse(ModelCatalogSchema, await (await guest.request('/api/models')).json());
  const agent = agentIn(catalog, input.agent);

  const { content, sent } = await filesThere(guest, input.content, uploads);

  const ticket = z.parse(
    TicketSchema,
    await post(guest, '/api/chats', { ...input, content, ...(agent ? { agent } : {}) }),
  );

  await sent();

  return ticket;
};

const logger = getLogger(['visor', 'vm-visors']);

export type LinkPlanning = (
  source: PlanningSource,
  key: string,
  owner: OwnerPrincipal | undefined,
) => Promise<void>;

export type VmChatInput = NewChatInput & { vm: string };

type Options = {
  guests: Guests;
  list: VmChatList;
  made: MadeWorktrees;
  addWorktree: (project: string, input: NewChatInput) => Promise<MadeWorktree>;
  discardWorktree: (made: MadeWorktree) => Promise<void>;
  linkPlanning: LinkPlanning;
  uploads: SentFiles;
};

const createUnusedWorktrees = ({
  made,
  discardWorktree,
}: Pick<Options, 'made' | 'discardWorktree'>) => {
  const discard = async (worktree: MadeWorktree) => {
    try {
      await discardWorktree(worktree);
      await made.forget(worktree.path);
    } catch (error) {
      logger.warning('Couldn’t take away the unused worktree at {path}: {error}', {
        path: worktree.path,
        error,
      });
    }
  };

  return {
    discard,
    clear: async () => {
      for (const worktree of await made.all()) if (!worktree.used) await discard(worktree);
    },
  };
};

const createStarting = () => {
  const vms: string[] = [];

  return {
    has: (vm: string) => vms.includes(vm),
    during: async <T>(vm: string, start: () => Promise<T>) => {
      vms.push(vm);

      try {
        return await start();
      } finally {
        vms.splice(vms.indexOf(vm), 1);
      }
    },
  };
};

export const createVmChatStarts = ({
  guests,
  list,
  made,
  addWorktree,
  discardWorktree,
  linkPlanning,
  uploads,
}: Options) => {
  const unused = createUnusedWorktrees({ made, discardWorktree });
  const starting = createStarting();

  const kept = async (vm: string, ticket: Ticket, project?: string) => {
    await list.keep(vm, [ticket], project);

    const chat = await list.get(ticket.key);

    if (chat?.vm !== vm) {
      throw new RequestError('unavailable', 'The VM’s Visor didn’t start a chat of its own.');
    }

    return chat;
  };

  const inWorktree = async (guest: Guest, vm: string, input: NewChatInput) => {
    const { vm: _vm, worktree: _worktree, folder: project, ...rest } = input;

    const ticket = await begin(
      guest,
      { ...rest, folder: vm, mode: 'worktree', worktree: vm },
      uploads,
    );

    return kept(vm, ticket, project);
  };

  const inNewWorktree = async (input: NewChatInput, project: string) => {
    const setup = vmSetupKey(NEW_VM, project);

    guests.doing.set(setup, 'making');

    const worktree = await addWorktree(project, input).catch((error: unknown) => {
      guests.doing.delete(setup);

      throw error;
    });

    await made.save(worktree);

    try {
      const guest = await guests.to(worktree.path, { setup, wakes: true, makes: true });
      const ticket = await inWorktree(guest, worktree.path, input);

      await made.save({ ...worktree, used: true });

      return ticket;
    } catch (error) {
      await unused.discard(worktree);

      throw error;
    }
  };

  const startIn = async ({ vm, ...input }: VmChatInput) => {
    const folder = input.folder && pathInVm(input.folder);
    const project = input.sideOf && list.projectOf(vm);

    if (vm !== input.worktree && !project && folder && !vmHolds(vm, folder)) {
      throw new RequestError('invalid-request', 'That VM doesn’t have this folder.');
    }

    const guest = await guests.to(vm, { wakes: true, makes: !input.sideOf });

    if (project) return inWorktree(guest, vm, { ...input, folder: project });

    if (vm === input.worktree) return inWorktree(guest, vm, input);

    return kept(vm, await begin(guest, { ...input, ...(folder ? { folder } : {}) }, uploads));
  };

  return {
    startingIn: starting.has,
    start: async (
      { planningSource, ...asked }: VmChatInput,
      owner?: OwnerPrincipal,
    ): Promise<Ticket> => {
      const ticket =
        asked.vm === NEW_VM && asked.folder
          ? await inNewWorktree(asked, asked.folder)
          : await starting.during(asked.vm, () => startIn(asked));

      if (planningSource) {
        await linkPlanning(planningSource, ticket.key, owner).catch((error: unknown) => {
          logger.warning('Couldn’t link {key} to its todo or event: {error}', {
            key: ticket.key,
            error,
          });
        });
      }

      return ticket;
    },
    clearUnused: unused.clear,
  };
};
