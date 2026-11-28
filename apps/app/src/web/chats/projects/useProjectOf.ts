import type { Project } from '@visor/shared/types';

import { useDashboardPart } from '~/web/data/dashboard';
import { repositoryName } from '~/web/repositories/RepositoryPicker';

/**
 * The project a chat's repository belongs to, or its folder when that isn't a project, as Projects
 * lists it. A chat with no repository has none.
 */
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
