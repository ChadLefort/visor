import { placeLabel } from '@visor/shared/chats/chat-place';
import type { Place } from '@visor/shared/chats/chat-place';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';

import type { ChatPlace } from './place';

export type Where = { project?: Project; place: Place };

export const whereHere = ({ folder, branch, name }: ChatPlace): Where => ({
  place: { kind: 'chosen', path: folder, label: branch ?? name },
});

export const isHere = ({ project, place }: Where, { folder }: ChatPlace) =>
  !project && place.kind === 'chosen' && place.path === folder;

export const whereName = (where: Where, launch: ChatPlace) => {
  if (isHere(where, launch)) return launch.name;

  return where.place.kind === 'chosen' ? repositoryName(where.place.path) : where.project?.name;
};

export const whereLabel = (where: Where, launch: ChatPlace) => {
  const { project, place } = where;

  if (isHere(where, launch)) return launch.branch ?? launch.name;

  const label = placeLabel(place, project);

  return project && project.path !== launch.repository ? `${project.name}, ${label}` : label;
};

export const whereProject = (where: Where, launch: ChatPlace) => {
  if (isHere(where, launch)) return launch.repository;

  return where.place.kind === 'chosen' ? where.place.path : where.project?.path;
};
