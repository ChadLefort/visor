import type { Project } from '@visor/shared/types';

import { useDashboardPart } from '~/web/data/dashboard';
import { repositoryName } from '~/web/repositories/RepositoryPicker';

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
