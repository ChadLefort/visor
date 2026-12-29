import { getLogger } from '@logtape/logtape';
import { apiPath } from '@visor/shared/api/api-paths';
import { acceptsFeedback } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import { enabledStages, workflowLookup } from '@visor/shared/workflow/workflow-config';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { repositoryIdentity } from '~/server/git/repository-identity';
import type { ProjectFiles } from '~/server/project-files/giving';
import type { ReadSettings } from '~/server/settings/repository';
import type { TicketWork } from '~/server/vm-branches/work';
import type { VmChatList } from '~/server/vm-visors/chat-list';
import { GUEST_TICKETS_PATH } from '~/server/vm-visors/guest-route';
import type { Guests } from '~/server/vm-visors/guests';
import type { OwnerProfile } from '~/server/vm-visors/owner-profile';
import type { VmChatStarts } from '~/server/vm-visors/start';
import { post } from '~/server/vm-visors/start-post';
import { findVm } from '~/server/vms/vm-cli';
import type { listVms } from '~/server/vms/vm-cli';
import { defaultBranch } from '~/server/workspaces/git-policy';

import { FeedbackTakenSchema, TicketFeedbackSchema, TicketNoteSchema } from './admit';
import type { NewTicket } from './admit';
import { allowedAsk, hasPull } from './allowed';
import type { TicketGrant, TicketGrants } from './grants';
import { ownersChange } from './owners-changes';
import { grantedView, withOwnPulls } from './shown';
import type { TicketAction, TicketAnswer, TicketAsk, TicketAskOf } from './ticket-asks';

const logger = getLogger(['visor', 'vm-tickets']);

type Options = {
  grants: TicketGrants;
  work: TicketWork;
  readSettings: ReadSettings;
  starts: Pick<VmChatStarts, 'helpTickets' | 'start' | 'get' | 'all' | 'drop'>;
  list: Pick<VmChatList, 'get' | 'keep' | 'showGrants'>;
  guests: Pick<Guests, 'to'>;
  projectFiles: Pick<ProjectFiles, 'give'>;
  owner: Pick<OwnerProfile, 'beforeMessage'>;
  vms: typeof listVms;
  ownKeys: () => Promise<ReadonlySet<string>>;
};

export type VmTicketInput = Omit<NewTicket, 'mode'> & {
  vm: string;
  link?: (() => Promise<unknown>) | undefined;
};

const isRefusal = (error: unknown) => error instanceof RequestError && error.status < 500;

const createOwnersWord = ({
  grants,
  readSettings,
  list,
  guests,
  owner,
}: Pick<Options, 'grants' | 'readSettings' | 'list' | 'guests' | 'owner'>) => {
  const noted = async (key: string, change: (grant: TicketGrant) => void) => {
    await grants.change(key, change);

    const chat = await list.get(key);

    if (chat?.vm) await list.keep(chat.vm, [chat]);
  };

  return {
    passOn: async (
      request: Request,
      key: string,
      grant: TicketGrant,
      pass: () => Promise<Response>,
    ) => {
      const change = await ownersChange(request, key, { grant, settings: await readSettings() });

      if (!change) return pass();

      const changed = { ...grant };

      change(changed);

      if (changed.mode === 'manual' && grant.mode !== 'manual') await noted(key, change);

      try {
        const response = await pass();

        if (response.ok) {
          const answer: unknown = await response
            .clone()
            .json()
            .catch(() => undefined);

          await noted(key, (current) => change(current, { answer }));
        } else if (response.status >= 500) await noted(key, change);

        return response;
      } catch (error) {
        if (!isRefusal(error)) await noted(key, change);

        throw error;
      }
    },
    handOff: async (key: string, feedback: string, pull: string, requestId: string) => {
      const chat = await list.get(key);

      if (!chat?.vm) throw new RequestError('not-found', 'That ticket isn’t in a VM.');

      if (!acceptsFeedback(chat)) return false;

      const guest = await guests.to(chat.vm, { wakes: true });

      await owner.beforeMessage(chat.vm);

      const since = new Date().toISOString();
      let before: TicketGrant['pushHold'];

      await noted(key, (grant) => {
        before = grant.pushHold && { ...grant.pushHold };
        grant.pushHold = { pull, since };
      });

      const takeOff = () =>
        noted(key, (grant) => {
          if (grant.pushHold?.since !== since) return;

          if (before) grant.pushHold = before;
          else delete grant.pushHold;
        });

      const given = z.encode(TicketFeedbackSchema, { key, feedback, pull, requestId });

      try {
        const { taken } = z.parse(
          FeedbackTakenSchema,
          await post(guest, GUEST_TICKETS_PATH, given),
        );

        if (!taken) await takeOff();

        return taken;
      } catch (error) {
        if (isRefusal(error)) await takeOff();

        throw error;
      }
    },
  };
};

const createStart = ({
  grants,
  work,
  readSettings,
  starts,
  projectFiles,
  vms,
}: Pick<Options, 'grants' | 'work' | 'readSettings' | 'starts' | 'projectFiles' | 'vms'>) => {
  starts.helpTickets({
    prepare: async (vm, guest, project) => {
      if (!(await findVm(vm, vms))?.clone) return;

      await work.sendDefaultBranch(vm, project);
      await projectFiles.give(vm, guest, project);
    },
    grant: async (vm, key, project, { mode, workflow }) => {
      const repository = await repositoryIdentity(project);

      await grants.give(key, {
        vm,
        project,
        mode,
        branches: [],
        ...(repository ? { repository } : {}),
        ...(workflow ? { workflow } : {}),
      });
    },
  });

  return async (
    { vm, link, key, project, agent, byAgent, ...ticket }: VmTicketInput,
    owner: OwnerPrincipal,
  ): Promise<Ticket> => {
    const settings = await readSettings();
    const stages = enabledStages(workflowLookup(settings)(ticket.workflow));

    return starts.start(
      {
        vm,
        folder: project,
        mode: vm === NEW_VM ? 'worktree' : 'folder',
        content: ticket.summary || key,
        ...(agent ? { agent } : {}),
      },
      {
        key,
        owner,
        link,
        ...(byAgent ? { origin: 'agent' as const } : {}),
        ticket: {
          ...ticket,
          mode: settings.workflowDefaultMode ?? 'manual',
          stages: stages.map(({ id, name }) => ({ id, name })),
        },
      },
    );
  };
};

const createMovedOn = (
  { grants, work, guests }: Pick<Options, 'grants' | 'work' | 'guests'>,
  grantOf: (key: string) => Promise<TicketGrant | undefined>,
) => {
  const bringBackOrNote = async (key: string, grant: TicketGrant) => {
    try {
      await work.bringBack(key, grant);
    } catch (error) {
      if (!(error instanceof RequestError && error.code === 'stale')) throw error;

      const note = z.encode(TicketNoteSchema, { key, note: error.message });

      await post(await guests.to(grant.vm), GUEST_TICKETS_PATH, note);
    }
  };

  return async (key: string) => {
    try {
      const grant = await grantOf(key);

      if (!grant) return;

      await grants.change(key, (current) => {
        current.behind = true;
      });
      await bringBackOrNote(key, grant);
      await grants.change(key, (current) => {
        delete current.behind;
      });
    } catch (error) {
      logger.warning('Couldn’t bring back the commits of {key}: {error}', { key, error });
    }
  };
};

const createBringLast =
  ({ work }: Pick<Options, 'work'>, grantOf: (key: string) => Promise<TicketGrant | undefined>) =>
  async (key: string) => {
    const grant = await grantOf(key);

    try {
      if (grant) await work.bringBack(key, grant);

      return [];
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);

      if (error instanceof RequestError && error.code === 'stale') return [why];

      throw new RequestError(
        'unavailable',
        `The ticket stays, because its commits couldn’t come back from the VM. ${why}`,
        { cause: error },
      );
    }
  };

export const createVmTickets = (options: Options) => {
  const { grants, work, readSettings, starts, list, ownKeys } = options;

  const grantOf = async (key: string): Promise<TicketGrant | undefined> => {
    const all = await grants.all();

    return Object.hasOwn(all, key) ? all[key] : undefined;
  };

  const perform = <A extends TicketAction>(
    action: A,
    ask: TicketAskOf<A>,
    grant: TicketGrant,
  ): Promise<TicketAnswer<A>> => work.answers[action](ask, grant);

  list.showGrants(async () => {
    const all = Object.entries(await grants.all());

    if (!all.length) return new Map();

    const settings = await readSettings();

    return new Map(all.map(([key, grant]) => [key, grantedView(grant, settings)]));
  });

  const { passOn, handOff } = createOwnersWord(options);
  const movedOn = createMovedOn(options, grantOf);

  const startingKeys = async () => {
    const keys = (await starts.all()).map(({ key }) => key);
    const starting = await Promise.all(keys.map(starts.get));

    return starting.flatMap((start) => (start?.ticket ? [start.key] : []));
  };

  return {
    grantOf,
    keys: async () => [...Object.keys(await grants.all()), ...(await startingKeys())],
    isHere: async (key: string) => (await ownKeys()).has(key),
    find: async (key: string) =>
      (await list.get(key)) ?? (await starts.all()).find((start) => start.key === key),
    drop: async (key: string) => {
      await starts.drop(key);
      await grants.forget([key]);
    },
    start: createStart(options),
    withPulls: async () => {
      const tickets = await Promise.all(
        Object.entries(await grants.all()).map(async ([key, grant]) => {
          const chat = await list.get(key);

          return chat ? [withOwnPulls(chat, grant)] : [];
        }),
      );

      return tickets.flat();
    },
    handOff,
    answer: async (vm: string, ask: TicketAsk) => {
      const all = await grants.all();
      const project = Object.hasOwn(all, ask.key) ? all[ask.key]?.project : undefined;

      const allowed = allowedAsk(vm, ask, {
        grants: all,
        workflow: workflowLookup(await readSettings()),
        defaultBranch: project && (await defaultBranch(project))?.name,
      });

      if ('refused' in allowed) throw new RequestError('invalid-request', allowed.refused);

      return perform(ask.action, ask, allowed.grant);
    },
    readsChecks: async ({ method, url }: Request, key: string) => {
      const { pathname } = new URL(url);
      const ci = `${apiPath('chat', { key })}/ci`;

      const reads =
        pathname === ci ||
        pathname.startsWith(`${ci}/`) ||
        (method === 'GET' && pathname === apiPath('chatLinks', { key }));

      if (!reads) return false;

      const grant = await grantOf(key);

      return grant !== undefined && hasPull(grant);
    },
    passOn: async (request: Request, key: string, pass: () => Promise<Response>) => {
      const grant = await grantOf(key);

      return grant ? passOn(request, key, grant, pass) : pass();
    },
    movedOn,
    catchUp: async (vm: string) => {
      for (const [key, grant] of Object.entries(await grants.all())) {
        if (grant.vm === vm && grant.behind) await movedOn(key);
      }
    },
    bringLast: createBringLast(options, grantOf),
  };
};

export type VmTickets = ReturnType<typeof createVmTickets>;
