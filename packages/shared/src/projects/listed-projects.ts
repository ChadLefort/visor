import { sectionProject } from '../sections/sections';
import type { Section } from '../sections/sections';
import { repositoryName } from './project-groups';
import type { Project } from './projects';

type ListedProject = { project: Project; known: boolean };

export const listedProjects = (
  projects: readonly Project[],
  sections: readonly Section[] = [],
): ListedProject[] => {
  const known = new Set(projects.map(({ path }) => path));

  const others = sections.flatMap(({ id }) => {
    const path = sectionProject(id);

    return path && !known.has(path) ? [{ path, name: repositoryName(path) }] : [];
  });

  return [
    ...projects.map((project) => ({ project, known: true })),
    ...others.map((project) => ({ project, known: false })),
  ];
};
