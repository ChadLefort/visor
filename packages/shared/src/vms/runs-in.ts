import type { Place } from '../chats/chat-place';
import { runtimeLabel } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';
import { vmHolds } from './vm-holds';
import { NEW_VM, vmSetupKey } from './vm-protocol';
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

const stillOffered = (picked: string, choices: readonly VmChoice[]) =>
  (choices.find(({ folder }) => folder === picked) ?? choices.at(-1))?.folder ?? null;

const worktreeVm = (
  worktree: string,
  projectVm: string | null | undefined,
  offers: ((folder: string) => boolean) | undefined,
) => {
  if (offers?.(worktree)) return worktree;

  return projectVm && (offers ? offers(projectVm) : vmHolds(projectVm, worktree))
    ? projectVm
    : null;
};

const projectVm = ({ path, vm }: Pick<Project, 'path' | 'vm'>, choices: readonly VmChoice[]) =>
  choices.find((choice) => choice.folder === vm || (vm === path && !choice.made))?.folder ?? null;

type Picking = {
  project?: Pick<Project, 'path' | 'vm'> | undefined;
  place: Place;
  projects?: readonly Pick<Project, 'path' | 'vm'>[] | undefined;
  vms: readonly Listed[] | undefined;
  picked: string | null | undefined;
};

export const newChatRunsIn = ({ project, place, projects = [], vms, picked }: Picking) => {
  const home = place.kind === 'chosen' ? projects.find(({ path }) => path === place.path) : project;
  const saved = home?.vm ?? null;
  const chosenPath = place.kind === 'chosen' && !home ? place.path : undefined;
  const apart = place.kind === 'existing' ? place.worktree.path : chosenPath;
  const directory = apart ?? home?.path;
  const choices = vmChoices(vms, directory, place.kind === 'worktree');

  const offers = (folder: string) =>
    choices.some((choice) => choice.made && choice.folder === folder);

  const homeVm = home && vms ? projectVm(home, choices) : saved;
  const usual = apart ? worktreeVm(apart, saved, vms && offers) : homeVm;
  const chosen = picked && (vms || !directory) ? stillOffered(picked, choices) : picked;
  const vm = chosen === undefined ? usual : chosen;

  return {
    choices: withVmInUse(choices, vm),
    vm,
    request: chosen === undefined && (apart || (vms && usual !== saved)) ? usual : chosen,
    setupKey: vm ? vmSetupKey(vm, home?.path) : undefined,
  };
};
