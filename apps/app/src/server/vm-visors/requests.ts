import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { ModelCatalogSchema } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CompletionViewSchema } from '@visor/shared/home/completion-views';
import { RequestError } from '@visor/shared/responses';
import { pathInVm } from '@visor/shared/vms/in-vm';
import * as z from 'zod/mini';

import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import { passToVm, ticketIn } from './forward';
import type { Guests } from './guests';
import type { OwnerSources } from './owner-profile';
import type { createVmChatRemoval } from './removal';
import type { ReadUsage } from './shown-here';
import type { VmChatStarts } from './start';

const NOT_STARTED = 'This chat starts once its VM is ready.';

const NOT_IN_VM = 'That chat isn’t in a VM.';

const WAKING = new Set<string>([API_PATHS.archive, API_PATHS.snooze]);

type Options = {
  list: VmChatList;
  guests: Guests;
  usage: ReadUsage;
  files: VmFiles;
  starts: Pick<VmChatStarts, 'get' | 'again'>;
  remove: ReturnType<typeof createVmChatRemoval>;
  models: Pick<OwnerSources['models'], 'listed'>;
};

export const createVmRequests = ({
  list,
  guests,
  usage,
  files,
  starts,
  remove,
  models,
}: Options) => {
  const modelsHere = async (answer: Response) => {
    const catalog = z.parse(ModelCatalogSchema, await answer.json());

    return Response.json(await models.listed(catalog), { headers: answer.headers });
  };

  const seenHere = async (vm: string, chat: Ticket, body: unknown) => {
    const { completion } = z.parse(CompletionViewSchema, body);
    const viewed = chat.completion?.id === completion;
    const { unseenCompletion: _unseen, ...seen } = chat;

    if (viewed) await list.keep(vm, [seen]);

    return Response.json({ key: chat.key, completion, viewed });
  };

  return {
    startAgain: async (key: string) => {
      const vm = (await list.get(key))?.vm;

      if (vm) await guests.to(vm, { wakes: true });
      else if (await starts.get(key)) await starts.again(key);
      else throw new RequestError('not-found', NOT_IN_VM);
    },
    forward: async (request: Request, key: string) => {
      const { pathname } = new URL(request.url);
      const posts = request.method === 'POST';
      const chat = await list.get(key);
      const start = chat ? undefined : await starts.get(key);
      const vm = chat?.vm ?? start?.vm;

      if (posts && pathname === apiPath('removeChat', { key })) return remove(request, key, vm);

      if (start) {
        if (pathname === apiPath('removeChat', { key })) return Response.json({ runs: [] });

        throw new RequestError('unavailable', start.error ?? NOT_STARTED);
      }

      if (!chat || !vm) throw new RequestError('not-found', NOT_IN_VM);

      const wakes = posts && (ticketIn(pathname) !== undefined || WAKING.has(pathname));

      try {
        const guest = await guests.to(vm, { wakes });

        const answer = await passToVm(guest, request, { usage, side: list.side(vm), files });

        return answer.ok && pathname === apiPath('chatModels', { key })
          ? await modelsHere(answer)
          : answer;
      } catch (error) {
        if (pathname !== API_PATHS.seen || guests.stateOf(vm) !== 'stopped') throw error;

        return seenHere(vm, chat, await request.json());
      }
    },
    forwardIn: async (request: Request, directory: string) => {
      const vm = await list.vmHolding(pathInVm(directory));

      if (!vm) throw new RequestError('not-found', 'No chat uses that VM any more.');

      return passToVm(await guests.to(vm), request, { usage, side: list.side(vm), files });
    },
  };
};
