import { isChat } from '@visor/shared/types';

import { createProjectActions, type ProjectActions } from '~/server/chats/projects';
import { readBoardItems } from '~/server/conversations/board-items';
import type { FolderRules } from '~/server/folders/owner-folders';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { createProjectIcons } from './project-icon';

export const createProjectActionsView = (projects: ProjectActions) => {
  const projectIcons = createProjectIcons();

  return {
    ...projects,
    projectIcon: async (path: string) => {
      if (!(await projects.readProjects()).some((project) => project.path === path))
        return undefined;

      return projectIcons(path).catch(
        () => /* The project still opens when its optional icon cannot be read. */ undefined,
      );
    },
  };
};

export const createProfileProjects = ({
  removeChat,
  ...feature
}: FeatureContext & {
  folderRules: () => FolderRules;
  /** Removes a chat with its browser pane and Chrome context, as the owner's Remove does. */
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
