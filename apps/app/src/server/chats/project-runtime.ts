import { isChat } from '@visor/shared/chats/ticket';
import type { ProjectSetup } from '@visor/shared/projects/projects';

import { createProjectActions } from '~/server/chats/projects';
import { readBoardItems } from '~/server/conversations/board-items';
import type { DirectoryRules } from '~/server/directories/owner-directories';
import type { ProjectFiles } from '~/server/project-files/giving';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { createProjectIcons } from './project-icon';

export const createProjectActionsView = (projects: ProfileProjects) => {
  const projectIcons = createProjectIcons();

  const optional = <Icon>(icon: Promise<Icon>) => icon.catch(() => undefined);

  return {
    ...projects,
    projectIcon: async (path: string) => {
      if (!(await projects.readProjects()).some((project) => project.path === path)) {
        return undefined;
      }

      return optional(projectIcons.read(path));
    },
    readProjectsWithIcons: async () =>
      Promise.all(
        (await projects.readProjects()).map(async (project) => {
          const version = (await optional(projectIcons.lastKnown(project.path)))?.version;

          return version ? { ...project, iconVersion: version } : project;
        }),
      ),
  };
};

export type ProjectActionsView = ReturnType<typeof createProjectActionsView>;

type ProfileProjects = ReturnType<typeof createProfileProjects>;

export const createProfileProjects = ({
  removeChat,
  ...feature
}: FeatureContext & {
  directoryRules: () => DirectoryRules;
  vmVisors: () => { projectFiles: Pick<ProjectFiles, 'picked'> };
  removeChat: (key: string) => Promise<void>;
}) => {
  const projectChats = async (path: string) =>
    (await readBoardItems(feature.harness(), feature.root())).filter(
      (item) => isChat(item) && item.repository === path,
    );

  const actions = createProjectActions({
    ...feature,
    removeChats: async (path) => {
      for (const { key } of await projectChats(path)) await removeChat(key);
    },
  });

  return {
    ...actions,
    setUpProject: async (input: ProjectSetup) => {
      const done = await actions.setUpProject(input);

      if (input.files) feature.vmVisors().projectFiles.picked(input.path);

      return done;
    },
    countProjectChats: async ({ path }: { path: string }) => ({
      chats: (await projectChats(path)).length,
    }),
  };
};
