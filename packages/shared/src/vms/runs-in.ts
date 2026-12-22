import type { Place } from '../chats/chat-place';
import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';
import { vmHolds } from './vm-holds';
import type { Vm } from './vm-protocol';

type Chosen = {
  project?: Pick<Project, 'path' | 'vm'>;
  place: Place;
  projects?: readonly Pick<Project, 'path' | 'vm'>[];
};

const folderOf = ({ project, place }: Chosen) => {
  if (place.kind === 'existing') return place.worktree.path;

  return place.kind === 'chosen' ? place.path : project?.path;
};

export const usualRunsIn = (chosen: Chosen) => {
  const { project, place, projects = [] } = chosen;
  const folder = folderOf(chosen);
  const home = place.kind === 'chosen' ? projects.find(({ path }) => path === folder) : project;

  return { folder, vm: home?.vm && folder && vmHolds(home.vm, folder) ? home.vm : null };
};

export const vmsHolding = <T extends Pick<Vm, 'folder' | 'clone'>>(
  vms: readonly T[],
  folder: string | undefined,
) => vms.filter((vm) => folder !== undefined && !vm.clone && vmHolds(vm.folder, folder));

export const OWN_VM = { label: 'Its own VM', description: 'Made along with its worktree' };

export const runsInLabel = (vm: string | null) =>
  vm ? `${repositoryName(vm)} VM` : 'This computer';
