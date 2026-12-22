import { getLogger } from '@logtape/logtape';
import type { NewChatInput } from '@visor/shared/chats/chats';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import { TicketSchema } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { pathInVm } from '@visor/shared/vms/in-vm';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';

import { answerOf } from './answers';
import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import type { Guest } from './guest';
import { GUEST_CHATS_PATH, GuestChatSchema } from './guest-route';
import type { Guests } from './guests';
import type { MadeWorktrees } from './made-worktrees';
import type { Start } from './saved-starts';

const logger = getLogger(['visor', 'vm-visors']);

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

const begin = async (guest: Guest, asked: z.infer<typeof GuestChatSchema>, files: VmFiles) => {
  const { key, chat } = asked;

  if (chat.folder) await post(guest, '/api/projects', { paths: [chat.folder] });

  const catalog = z.parse(ModelCatalogSchema, await (await guest.request('/api/models')).json());
  const agent = agentIn(catalog, chat.agent);
  const { content, sent } = await files.there(guest, key, chat.content);

  const there = z.encode(GuestChatSchema, {
    ...asked,
    chat: { ...chat, content, ...(agent ? { agent } : {}) },
  });

  const ticket = z.parse(TicketSchema, await post(guest, GUEST_CHATS_PATH, there));

  await sent();

  return ticket;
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

type Posting = { vm: string; done: Promise<unknown> };

type PosterOptions = {
  guests: Guests;
  list: VmChatList;
  made: MadeWorktrees;
  files: VmFiles;
  linkPlanning: LinkPlanning;
};

export const createPoster = ({ guests, list, made, files, linkPlanning }: PosterOptions) => {
  const posting = new Map<string, Posting>();

  const postTo = async (vm: string, { chat, owner, ...start }: Start) => {
    const { key } = start;
    const { vm: _vm, planningSource, ...asked } = chat;
    const guest = await guests.to(vm, { wakes: true, makes: !chat.sideOf });
    const { place, project } = placeIn(vm, chat, list);
    const { asides, fromOwner, origin } = start;

    // oxlint-disable-next-line visor/comments -- the tunnel can drop after the VM got the request
    // From here on the chat can be there and work in it, even when its answer gets lost.
    await made.use(vm);

    const ticket = await begin(
      guest,
      { key, asides, fromOwner, origin, chat: { ...asked, ...place } },
      files,
    );

    await list.keep(vm, [ticket], project);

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
