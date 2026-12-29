import * as z from 'zod/mini';

import { runtimeLabel, worksInVm } from '../chats/ticket';
import type { Ticket, WorkspaceRuntime } from '../chats/ticket';
import { START_RUNTIME_WORDS } from '../chats/workspace-runtimes';
import type { RuntimeWords } from '../chats/workspace-runtimes';
import { repositoryName } from '../projects/project-groups';
import { vmsSharing } from './vm-holds';
import { NEW_VM } from './vm-protocol';
import type { Vm } from './vm-protocol';
import { VM_WORDS } from './vm-words';

type Listed = Pick<Vm, 'folder' | 'clone'>;

export type VmChoice = {
  folder: string;
  label: string;
  description: string;
  made: boolean;
  copies: boolean;
};

export const runsInLabel = (vm: string | null, choices: readonly VmChoice[] = []) =>
  choices.find(({ folder }) => folder === vm)?.label ??
  (vm ? VM_WORDS.named.replace('{name}', () => repositoryName(vm)) : runtimeLabel('host'));

export const ticketRunsInLabel = ({
  vm,
  workspaceRuntime,
}: Pick<Ticket, 'vm' | 'workspaceRuntime'>) =>
  vm ? runsInLabel(vm) : runtimeLabel(workspaceRuntime);

const madeChoice = ({ folder, clone }: Listed): VmChoice => ({
  folder,
  made: true,
  copies: clone,
  label: runsInLabel(folder),
  description: clone ? VM_WORDS.copy : VM_WORDS.mounted.replace('{folder}', () => folder),
});

const unmadeChoice = (folder: string): VmChoice => ({
  folder,
  made: false,
  copies: true,
  label: runsInLabel(folder),
  description: VM_WORDS.unmade,
});

const NEW_CHOICE: VmChoice = {
  folder: NEW_VM,
  made: false,
  copies: true,
  ...VM_WORDS.fresh,
};

export const vmChoices = (
  vms: readonly Listed[] | undefined,
  folder: string | undefined,
  newWorktree = false,
) => {
  if (!folder || !vms) return [];

  const sharing = vmsSharing(vms, folder);
  const usable = vms.filter((vm) => vm.folder === folder || sharing.includes(vm));

  // oxlint-disable-next-line visor/comments -- devvm has one VM per folder, and won't copy a repo another VM mounts
  // So a directory with a VM gets no second one, while each new worktree of it can have its own.
  const fresh = newWorktree && usable.every((vm) => vm.clone);

  return [
    ...(usable.length ? usable.map(madeChoice) : [unmadeChoice(folder)]),
    ...(fresh ? [NEW_CHOICE] : []),
  ];
};

export const withVmInUse = (choices: readonly VmChoice[], vm: string | null): VmChoice[] => {
  if (!vm || choices.some(({ folder }) => folder === vm)) return [...choices];

  const inUse =
    vm === NEW_VM
      ? NEW_CHOICE
      : { folder: vm, made: false, copies: false, label: runsInLabel(vm), description: vm };

  return [...choices, inUse];
};

export type TicketRunsIn = RuntimeWords & { id: string; runtime: WorkspaceRuntime; vm?: string };

export const ticketRunsInChoices = (
  { repository, vm }: Pick<Ticket, 'repository' | 'vm'>,
  vms: readonly Listed[] = [],
): TicketRunsIn[] => [
  { id: 'host', runtime: 'host', ...START_RUNTIME_WORDS.host },
  { id: 'vm', runtime: 'vm', ...VM_WORDS.own },
  ...withVmInUse((repository ? vmsSharing(vms, repository) : []).map(madeChoice), vm ?? null).map(
    ({ folder, label, description }) => ({
      id: folder,
      runtime: 'vm' as const,
      vm: folder,
      label,
      description,
    }),
  ),
];

export const ticketRunsInId = ({ vm, workspaceRuntime }: Pick<Ticket, 'vm' | 'workspaceRuntime'>) =>
  vm ?? workspaceRuntime ?? 'host';

const AsksSchema = z.object({
  project: z.string(),
  where: z.boolean(),
  files: z.boolean(),
});

export const RunsInSchema = z.object({
  asks: z.optional(AsksSchema),
  vm: z.nullable(z.string()),
  choices: z.array(
    z.object({
      vm: z.nullable(z.string()),
      label: z.string(),
      description: z.optional(z.string()),
      copies: z.optional(z.boolean()),
    }),
  ),
});

export type RunsIn = z.infer<typeof RunsInSchema>;

export const pickedRunsIn = ({ vm, choices }: RunsIn, picked: string | null | undefined) => {
  if (picked === undefined || !choices.length) return vm;

  return picked === null || choices.some((choice) => choice.vm === picked)
    ? picked
    : (choices.at(-1)?.vm ?? null);
};

const getsCopy = ({ choices }: Pick<RunsIn, 'choices'>, vm: string | null) =>
  choices.some((choice) => choice.vm === vm && choice.copies);

export const asksForFiles = (runsIn: RunsIn, vm: string | null) =>
  Boolean(runsIn.asks?.files) && getsCopy(runsIn, vm);

export const asksAtStart = (runsIn: RunsIn, vm: string | null) =>
  Boolean(runsIn.asks?.where) || asksForFiles(runsIn, vm);

export const startAfterAnswer = (picked: string | null, project: string | null) =>
  picked === NEW_VM && project !== null ? NEW_VM : project;

export const vmOf = (ticket: Pick<Ticket, 'workspace' | 'vm'>) =>
  worksInVm(ticket) ? (ticket.vm ?? NEW_VM) : undefined;
