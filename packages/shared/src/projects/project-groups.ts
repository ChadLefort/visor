import type { ProjectColor } from './projects';

type GroupProject = { path: string; name: string; color?: ProjectColor };

type GroupChat = { key: string; repository?: string };

export const repositoryName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path;

export const projectTone = (color?: ProjectColor) =>
  !color || color === 'default' ? 'muted' : color;

export const projectGroups = <Project extends GroupProject, Chat extends GroupChat>(
  projects: readonly Project[],
  chats: readonly Chat[],
  pinned: readonly string[],
  elsewhere: readonly string[],
) => {
  const known = new Set(projects.map((project) => project.path));

  const order = (project: Project) => {
    const index = pinned.indexOf(project.path);

    return index === -1 ? pinned.length : index;
  };

  const directories = [
    ...new Set(
      [...chats.flatMap((chat) => chat.repository ?? []), ...elsewhere].filter(
        (path) => !known.has(path),
      ),
    ),
  ].map((path): GroupProject => ({ path, name: repositoryName(path) }));

  const ordered: GroupProject[] = [
    ...projects.toSorted((a, b) => order(a) - order(b)),
    ...directories,
  ];

  return {
    groups: ordered.map((project) => ({
      project,
      known: known.has(project.path),
      chats: chats.filter((chat) => chat.repository === project.path),
    })),
    general: chats.filter((chat) => !chat.repository),
  };
};
