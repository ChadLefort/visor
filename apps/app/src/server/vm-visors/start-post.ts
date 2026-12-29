import { getLogger } from '@logtape/logtape';
import type { NewChatInput } from '@visor/shared/chats/chats';
import { TicketSchema } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { OutsideWork } from '~/server/vm-outside/outside';
import { NewTicketSchema } from '~/server/vm-tickets/admit';
import { passedWord } from '~/server/workflow/owners-word';

import { answerOf } from './answers';
import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import type { Guest } from './guest';
import {
  GUEST_CHATS_PATH,
  GUEST_MESSAGES_PATH,
  GUEST_TICKETS_PATH,
  GuestChatSchema,
} from './guest-route';
import type { Guests } from './guests';
import type { MadeWorktrees } from './made-worktrees';
import type { OwnerProfile } from './owner-profile';
import type { Start, StartTicket } from './saved-starts';
import type { VmSide } from './shown-here';
import type { GuestMessage } from './start-follow-ups';

const logger = getLogger(['visor', 'vm-visors']);

export const post = async (guest: Guest, path: string, body: unknown) => {
  const response = await guest.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  return answerOf(response);
};

type MessengerOptions = {
  guests: Guests;
  files: VmFiles;
  ownerProfile: Pick<OwnerProfile, 'beforeMessage'>;
};

export const createMessenger =
  ({ guests, files, ownerProfile }: MessengerOptions) =>
  async (vm: string, message: GuestMessage) => {
    const guest = await guests.to(vm, { wakes: true });

    await ownerProfile.beforeMessage(vm);

    const { content, sent } = await files.there(guest, message.key, message.content, {
      shared: true,
    });

    await post(guest, GUEST_MESSAGES_PATH, { ...message, content });
    await sent();
  };

const begin = async (
  guest: Guest,
  asked: z.infer<typeof GuestChatSchema>,
  { files, shared, side }: { files: VmFiles; shared: boolean; side: VmSide },
) => {
  const { key, chat, run } = asked;

  if (chat.folder) await post(guest, '/api/projects', { paths: [chat.folder] });

  const { content, sent } = await files.there(guest, key, run?.description ?? chat.content, {
    shared,
  });

  const encoded = z.encode(GuestChatSchema, {
    ...asked,
    chat: { ...chat, ...(run ? {} : { content }) },
    ...(run ? { run: { ...run, description: content } } : {}),
  });

  const there = { ...encoded, chat: side.outside.there(encoded.chat) };

  const ticket = z.parse(TicketSchema, await post(guest, GUEST_CHATS_PATH, there));

  return { ticket, sent };
};

type AskedTicket = Pick<Start, 'key' | 'origin'> & {
  ticket: StartTicket;
  agent: NewChatInput['agent'];
  project: string;
};

const beginTicket = async (
  guest: Guest,
  { key, origin, ticket, agent, project }: AskedTicket,
  files: VmFiles,
) => {
  await post(guest, '/api/projects', { paths: [project] });

  const { stages: _stages, ...asked } = ticket;

  const { content: description, sent } = await files.there(guest, key, ticket.description, {
    shared: true,
  });

  const body = z.encode(NewTicketSchema, {
    ...asked,
    key,
    project,
    description,
    ...(agent ? { agent } : {}),
    ...(origin === 'agent' ? { byAgent: true as const } : {}),
  });

  return { ticket: z.parse(TicketSchema, await post(guest, GUEST_TICKETS_PATH, body)), sent };
};

export type LinkPlanning = (
  source: PlanningSource,
  key: string,
  owner: OwnerPrincipal,
) => Promise<void>;

const placeIn = (vm: string, chat: NewChatInput, list: VmChatList) => {
  const own = chat.vm === NEW_VM || chat.vm === chat.worktree;
  const project = own ? chat.folder : chat.sideOf && list.projectOf(vm);

  if (project) return { project, place: { folder: vm, mode: 'worktree' as const, worktree: vm } };

  return { place: chat.folder ? { folder: pathInVm(chat.folder) } : {} };
};

export const requireHeld = (vm: string, chat: NewChatInput, list: VmChatList) => {
  const { place, project } = placeIn(vm, chat, list);

  if (vm !== NEW_VM && !project && place.folder && !vmHolds(vm, place.folder)) {
    throw new RequestError('invalid-request', 'That VM doesn’t have this folder.');
  }
};

export type TicketHelp = {
  prepare: (vm: string, guest: Guest, project: string) => Promise<void>;
  grant: (vm: string, key: string, project: string, ticket: StartTicket) => Promise<void>;
};

type Posting = { vm: string; done: Promise<unknown> };

type PosterOptions = {
  guests: Guests;
  list: VmChatList;
  made: MadeWorktrees;
  files: VmFiles;
  linkPlanning: LinkPlanning;
  ownerProfile: Pick<OwnerProfile, 'beforeChat' | 'beforeMessage'>;
  outside: Pick<OutsideWork, 'heard'>;
  ticketHelp: Promise<TicketHelp>;
};

export const createPoster = ({
  guests,
  list,
  made,
  files,
  linkPlanning,
  ownerProfile,
  outside,
  ticketHelp,
}: PosterOptions) => {
  const posting = new Map<string, Posting>();

  const postTo = async (vm: string, { chat, owner, ticket: work, ...start }: Start) => {
    const { key } = start;
    const { vm: _vm, planningSource, ...asked } = chat;
    const guest = await guests.to(vm, { wakes: true, makes: !chat.sideOf });
    const { place, project } = placeIn(vm, chat, list);
    const { asides, fromOwner, said, origin, linkedFrom, limits, run } = start;

    // oxlint-disable-next-line visor/comments -- the tunnel can drop after the VM got the request
    // From here on the chat can be there and work in it, even when its answer gets lost.
    await made.use(vm);
    list.expect(key, { origin, linkedFrom });

    if (fromOwner) outside.heard(key, key);

    await ownerProfile.beforeChat(vm, guest.request);

    if (work && chat.folder) {
      await (await ticketHelp).grant(vm, key, chat.folder, work);
    }

    const { ticket, sent } =
      work && place.folder
        ? await beginTicket(
            guest,
            { key, origin, ticket: work, agent: chat.agent, project: place.folder },
            files,
          )
        : await begin(
            guest,
            {
              key,
              asides,
              fromOwner,
              word: said && passedWord(said),
              origin,
              limits,
              run,
              chat: { ...asked, ...place },
            },
            { files, shared: linkedFrom !== undefined, side: list.side(vm) },
          );

    await list.keep(vm, [ticket], project);
    await sent();

    const kept = await list.get(key);

    if (kept?.vm !== vm) {
      throw new RequestError('unavailable', 'The VM’s Visor didn’t start a chat of its own.');
    }

    if (planningSource && owner) {
      await linkPlanning(planningSource, key, owner).catch((error: unknown) => {
        logger.warning('Couldn’t link {key} to its todo or event: {error}', { key, error });
      });
    }

    return kept;
  };

  return {
    posting,
    post: async (vm: string, start: Start) => {
      const done = postTo(vm, start);

      posting.set(start.key, { vm, done });

      try {
        return await done;
      } finally {
        posting.delete(start.key);
      }
    },
  };
};

export type Poster = ReturnType<typeof createPoster>;
