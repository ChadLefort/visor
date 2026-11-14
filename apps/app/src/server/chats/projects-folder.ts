import {
  folderRepositories,
  isRepository,
  type RepositoryProvider,
} from '@/server/repositories/repositories';
import type { SettingsRepository } from '@/server/settings/repository';

import type { ProjectActions } from './projects';

// How long startup waits for visor to say which project Jira tickets used to start in.
const LOOK_FOR_MS = 10_000;

// Before Jira tickets started in a chosen project, an unset choice meant the first repository a
// provider of its own claims, like a monorepo visor has a provider for. A visor that can't say in
// time leaves it unset, so Settings asks.
const detectedJiraRepository = async (
  repositories: readonly string[],
  providerOf: RepositoryProvider,
  lookFor: number,
) => {
  const look = async () => {
    for (const path of repositories) if ((await providerOf(path))?.generic === false) return path;

    return undefined;
  };

  let timer: ReturnType<typeof setTimeout> | undefined;

  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(resolve, lookFor, undefined);
  });

  try {
    return await Promise.race([look(), late]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * A profile from before projects found its repositories in one Projects folder. Once, at startup,
 * those repositories, worktree checkouts among them as that list had them, and the one Jira tickets
 * start in become projects, unless the folder rules refuse one. The Jira choice is kept only once
 * its repository is a project, and the settings are saved without the folder.
 */
export const carryOverProjectsFolder = async (
  settings: Pick<SettingsRepository, 'read' | 'update' | 'retiredProjectsFolder'>,
  projects: Pick<ProjectActions, 'includeProjects'>,
  providerOf: RepositoryProvider,
  { lookFor = LOOK_FOR_MS } = {},
) => {
  const folder = await settings.retiredProjectsFolder();

  if (!folder) return;

  const { revision, settings: values } = await settings.read();
  const found = (await folderRepositories(folder, { worktrees: true })).map(({ path }) => path);
  const chosen = values.jiraWorkspace;
  const jiraProject = chosen && !found.includes(chosen) && (await isRepository(chosen));
  const kept = await projects.includeProjects(jiraProject ? [...found, chosen] : found);
  const jira = chosen ?? (await detectedJiraRepository(kept, providerOf, lookFor));
  const { jiraWorkspace: _unchecked, ...rest } = values;

  // A choice that didn't become a project is dropped, so Settings asks for one.
  await settings.update({
    revision,
    settings: { ...rest, ...(jira && kept.includes(jira) ? { jiraWorkspace: jira } : {}) },
  });
};
