import type { LinkedChat, LinkedChatRequest, LinkMember } from '@visor/shared/link/link';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { vmHolds } from '@visor/shared/vms/vm-holds';

import { isRepository } from '~/server/repositories/repositories';
import { VM_GONE } from '~/server/vm-visors/passing';
import type { VmVisors } from '~/server/vm-visors/service';
import { receivedWord } from '~/server/workflow/owners-word';

import { handOffKey } from './linked-chats';
import type { LinkedReportInput } from './linked-chats';
import { linkedFromOf, requestIdOf, requireStartedBy } from './linked-from';

type VmChatRequest = { vm: string; request: LinkedChatRequest };

type VmChatsOptions = {
  vmVisors: () => Pick<VmVisors, 'linked' | 'start'>;
  projectFor: (repository: string) => Promise<string | undefined>;
  settingsFor: (model: ModelChoice) => Promise<AgentSettings>;
  requireModelForVm: (model: ModelChoice | undefined) => Promise<void>;
  track: (input: LinkedReportInput) => Promise<void>;
};

const BRIEF =
  "A chat outside this VM asked for this. Your last answer is shown there to the owner as it is, so answer the request itself. Don't add a summary of it or a note to that chat. Your later answers here go back there too.";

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
  const { vmVisors, settingsFor, requireModelForVm, track } = options;

  const agentFor = async (model: ModelChoice | undefined) => {
    await requireModelForVm(model);

    return model && settingsFor(model);
  };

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
    await agentFor(request.model);

    const message = requestIdOf(caller, request);

    await linked.send({
      key,
      content: request.prompt,
      requestId: message,
      word: request.word,
      model: request.model,
    });

    return { key, summary: chat.summary, message };
  };

  const start = async (caller: LinkMember, { vm, request }: VmChatRequest): Promise<LinkedChat> => {
    const { linked, start } = vmVisors();

    if (!(await linked.vms.holds(vm))) {
      throw new RequestError('invalid-request', VM_GONE);
    }

    const agent = await agentFor(request.model);

    return start(
      {
        vm,
        content: request.prompt,
        asides: [BRIEF],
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

    const { key, summary, message } = request.continue
      ? await carryOn(caller, asked, request.continue)
      : await start(caller, asked);

    await track({ chat: key, summary, vm, to: { url: caller.url, key: request.origin.key } });

    return { key, summary, ...(message ? { message } : {}) };
  };
};

export type VmChatFor = ReturnType<typeof createVmChatFor>;
