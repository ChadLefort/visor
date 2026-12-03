import { isChat } from '@visor/shared/types';

import { createProjectActions } from '~/server/chats/projects';
import type { ProjectActions } from '~/server/chats/projects';
import { readBoardItems } from '~/server/conversations/board-items';
import type { DirectoryRules } from '~/server/directories/owner-directories';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { createProjectIcons } from './project-icon';

export const createProjectActionsView = (projects: ProjectActions) => {
  const projectIcons = createProjectIcons();

  const readIcon = (path: string) =>
    projectIcons(path).catch(
      () => /* The project still opens when its optional icon cannot be read. */ undefined,
    );

  return {
    ...projects,
    projectIcon: async (path: string) => {
      if (!(await projects.readProjects()).some((project) => project.path === path)) {
        return undefined;
      }

      return readIcon(path);
    },
    readProjectsWithIcons: async () =>
      Promise.all(
        (await projects.readProjects()).map(async (project) => {
          const version = (await readIcon(project.path))?.version;

          return version ? { ...project, iconVersion: version } : project;
        }),
      ),
  };
};

export type ProjectActionsView = ReturnType<typeof createProjectActionsView>;

export const createProfileProjects = ({
  removeChat,
  ...feature
}: FeatureContext & {
  directoryRules: () => DirectoryRules;
  removeChat: (key: string) => Promise<void>;
}) =>
  createProjectActions({
    ...feature,
    removeChats: async (path) => {
      const items = await readBoardItems(feature.harness(), feature.root());

      for (const item of items) {
        if (!isChat(item) || item.repository !== path) continue;

        await removeChat(item.key);
      }
    },
  });
