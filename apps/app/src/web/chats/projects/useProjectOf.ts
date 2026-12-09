import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';

import { useDashboardPart } from '~/web/data/dashboard';

export const useProjectOf = () => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];

  return (repository: string | undefined): Project | undefined => {
    if (!repository) return;

    return (
      projects.find((project) => project.path === repository) ?? {
        path: repository,
        name: repositoryName(repository),
      }
    );
  };
};
