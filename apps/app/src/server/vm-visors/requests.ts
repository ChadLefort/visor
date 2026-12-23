import { API_PATHS } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CompletionViewSchema } from '@visor/shared/home/completion-views';
import { RequestError } from '@visor/shared/responses';
import { pathInVm } from '@visor/shared/vms/in-vm';
import * as z from 'zod/mini';

import type { VmChatList } from './chat-list';
import type { SentFiles } from './files';
import { passToVm, TICKETS } from './forward';
import type { Guests } from './guests';
import type { createVmChatRemoval } from './removal';
import type { ReadUsage } from './shown-here';

const WAKING = new Set<string>([API_PATHS.archive, API_PATHS.snooze]);

type Options = {
  list: VmChatList;
  guests: Guests;
  usage: ReadUsage;
  uploads: SentFiles;
  remove: ReturnType<typeof createVmChatRemoval>;
};

export const createVmRequests = ({ list, guests, usage, uploads, remove }: Options) => {
  const seenHere = async (vm: string, chat: Ticket, body: unknown) => {
    const { completion } = z.parse(CompletionViewSchema, body);
    const viewed = chat.completion?.id === completion;
    const { unseenCompletion: _unseen, ...seen } = chat;

    if (viewed) await list.keep(vm, [seen]);

    return Response.json({ key: chat.key, completion, viewed });
  };

  return {
    forward: async (request: Request, key: string) => {
      const chat = await list.get(key);
      const vm = chat?.vm;

      if (!vm) throw new RequestError('not-found', 'That chat isn’t in a VM.');

      const { pathname } = new URL(request.url);
      const posts = request.method === 'POST';

      if (posts && pathname.startsWith(TICKETS) && pathname.endsWith('/remove')) {
        return remove(request, key, vm);
      }

      const wakes = posts && (pathname.startsWith(TICKETS) || WAKING.has(pathname));

      try {
        const guest = await guests.to(vm, { wakes });

        return await passToVm(guest, request, { usage, side: list.side(vm), uploads });
      } catch (error) {
        if (pathname !== API_PATHS.seen || guests.doing.get(vm) !== 'stopped') throw error;

        return seenHere(vm, chat, await request.json());
      }
    },
    forwardIn: async (request: Request, directory: string) => {
      const vm = await list.vmHolding(pathInVm(directory));

      if (!vm) throw new RequestError('not-found', 'No chat uses that VM any more.');

      return passToVm(await guests.to(vm), request, { usage, side: list.side(vm), uploads });
    },
  };
};
