import type { LinkedChat, LinkMember, VmChatRequest } from '@visor/shared/link/link';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { vmHolds } from '@visor/shared/vms/vm-holds';

import { isRepository } from '~/server/repositories/repositories';
import { requireVmModel } from '~/server/vm-visors/require-model';
import type { VmVisors } from '~/server/vm-visors/service';
import { receivedWord } from '~/server/workflow/owners-word';

import { briefFrom, handOffKey } from './linked-chats';
import type { LinkedReportInput } from './linked-chats';
import { linkedFromOf, requestIdOf, requireStartedBy } from './linked-from';

type VmChatsOptions = {
  vmVisors: () => Pick<VmVisors, 'linked' | 'start'>;
  projectFor: (repository: string) => Promise<string | undefined>;
  settingsFor: (model: ModelChoice) => Promise<AgentSettings>;
  track: (input: LinkedReportInput) => Promise<void>;
};

const placeIn = async (
  { vmVisors, projectFor }: Pick<VmChatsOptions, 'vmVisors' | 'projectFor'>,
  vm: string,
  repository: string | undefined,
) => {
  const project = await vmVisors().linked.projectOf(vm);

  if (project) return { folder: project, worktree: vm, mode: 'worktree' as const };

  const asked = repository && (await projectFor(repository));
  const folder = asked && vmHolds(vm, asked) ? asked : (await isRepository(vm)) && vm;

  return { mode: 'folder' as const, ...(folder ? { folder } : {}) };
};

export const createVmChatFor = (options: VmChatsOptions) => {
  const { vmVisors, settingsFor, track } = options;

  const carryOn = async (
    caller: LinkMember,
    { vm, request }: VmChatRequest,
    key: string,
  ): Promise<LinkedChat> => {
    const { linked } = vmVisors();
    const [chat] = await linked.tickets([key]);

    if (chat?.vm !== vm) {
      throw new RequestError('not-found', 'That chat isn’t in this VM any more.');
    }

    requireStartedBy(chat, caller, request.origin.key);

    await linked.send({
      key,
      content: request.prompt,
      requestId: requestIdOf(caller, request),
      word: request.word,
      model: request.model,
    });

    return { key, summary: chat.summary };
  };

  const start = async (caller: LinkMember, { vm, request }: VmChatRequest): Promise<LinkedChat> => {
    const { linked, start } = vmVisors();

    if (!(await linked.vms.holds(vm))) {
      throw new RequestError('invalid-request', 'That VM isn’t on this machine any more.');
    }

    requireVmModel(request.model);

    const agent = request.model && (await settingsFor(request.model));

    return start(
      {
        vm,
        content: request.prompt,
        asides: [briefFrom(caller, request)],
        ...(await placeIn(options, vm, request.repository)),
        ...(agent ? { agent } : {}),
        ...(request.word ? { said: receivedWord(request.word) } : {}),
      },
      {
        key: handOffKey(caller, request),
        origin: 'agent',
        linkedFrom: linkedFromOf(caller, request),
        limits: {
          ...(request.guarded ? { guarded: true } : {}),
          ...(request.sandboxed ? { sandboxed: true } : {}),
        },
      },
    );
  };

  return async (caller: LinkMember, asked: VmChatRequest): Promise<LinkedChat> => {
    const { vm, request } = asked;

    const { key, summary } = request.continue
      ? await carryOn(caller, asked, request.continue)
      : await start(caller, asked);

    await track({ chat: key, summary, vm, to: { url: caller.url, key: request.origin.key } });

    return { key, summary };
  };
};

export type VmChatFor = ReturnType<typeof createVmChatFor>;
