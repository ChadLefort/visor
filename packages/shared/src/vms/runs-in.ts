import * as z from 'zod/mini';

import { runtimeLabel } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { repositoryName } from '../projects/project-groups';
import { vmHolds } from './vm-holds';
import { NEW_VM } from './vm-protocol';
import type { Vm } from './vm-protocol';

type Listed = Pick<Vm, 'folder' | 'clone'>;

export type VmChoice = { folder: string; label: string; description: string; made: boolean };

export const runsInLabel = (vm: string | null, choices: readonly VmChoice[] = []) =>
  choices.find(({ folder }) => folder === vm)?.label ??
  (vm ? `${repositoryName(vm)} VM` : 'This computer');

export const ticketRunsInLabel = ({
  vm,
  workspaceRuntime,
}: Pick<Ticket, 'vm' | 'workspaceRuntime'>) =>
  vm ? runsInLabel(vm) : runtimeLabel(workspaceRuntime);

export const OWN_VM = { label: 'Its own VM', description: 'Made along with its worktree' };

export const vmsHolding = <T extends Listed>(vms: readonly T[], folder: string | undefined) =>
  vms.filter((vm) => folder !== undefined && !vm.clone && vmHolds(vm.folder, folder));

const madeChoice = ({ folder, clone }: Listed): VmChoice => ({
  folder,
  made: true,
  label: runsInLabel(folder),
  description: clone ? 'Works on its own copy of the code' : `Works on your files in ${folder}`,
});

const newChoice = (folder: string, newWorktree: boolean): VmChoice => ({
  folder: newWorktree ? NEW_VM : folder,
  made: false,
  label: 'New VM',
  description: newWorktree
    ? 'For this worktree alone, made when you send'
    : 'Made when you send, with its own copy of the code',
});

export const vmChoices = (
  vms: readonly Listed[] | undefined,
  folder: string | undefined,
  newWorktree = false,
) => {
  if (!folder || !vms) return [];

  const usable = vms.filter(
    (vm) => vm.folder === folder || (!vm.clone && vmHolds(vm.folder, folder)),
  );

  // oxlint-disable-next-line visor/comments -- devvm has one VM per folder, and won't copy a repo another VM mounts
  // So a directory with a VM gets no second one, while each new worktree of it can have its own.
  const offered = newWorktree ? usable.every((vm) => vm.clone) : !usable.length;

  return [...usable.map(madeChoice), ...(offered ? [newChoice(folder, newWorktree)] : [])];
};

export const withVmInUse = (choices: readonly VmChoice[], vm: string | null): VmChoice[] => {
  if (!vm || choices.some(({ folder }) => folder === vm)) return [...choices];

  const inUse =
    vm === NEW_VM
      ? newChoice(vm, true)
      : { folder: vm, made: false, label: runsInLabel(vm), description: vm };

  return [...choices, inUse];
};

export const RunsInSchema = z.object({
  vm: z.nullable(z.string()),
  choices: z.array(
    z.object({
      vm: z.nullable(z.string()),
      label: z.string(),
      description: z.optional(z.string()),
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
