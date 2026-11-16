import { linkedProjectKeys } from '@visor/shared/jira-panel';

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

// The repositories outside the folder that Jira keys start in, which become projects too.
const linkedOutside = async (linked: readonly string[], found: readonly string[]) => {
  const outside = linked.filter((path) => !found.includes(path));
  const repositories = await Promise.all(outside.map(isRepository));

  return outside.filter((_, index) => repositories[index]);
};

// Each key keeps only the projects that were kept, and a key left with none is dropped.
const keptLinks = (links: Record<string, string[]>, kept: readonly string[]) =>
  Object.fromEntries(
    Object.entries(links).flatMap(([key, paths]) => {
      const left = paths.filter((path) => kept.includes(path));

      return left.length ? [[key, left]] : [];
    }),
  );

/**
 * A profile from before projects found its repositories in one Projects folder. Once, at startup,
 * those repositories, worktree checkouts among them as that list had them, and the ones Jira keys
 * start in become projects, unless the folder rules refuse one. A key keeps only the repositories
 * that became projects, and the settings are saved without the folder.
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
  const linked = [...new Set(Object.values(values.jiraProjects ?? {}).flat())];
  const kept = await projects.includeProjects([...found, ...(await linkedOutside(linked, found))]);

  const detected = linked.length
    ? undefined
    : await detectedJiraRepository(kept, providerOf, lookFor);

  const links = detected
    ? Object.fromEntries(
        linkedProjectKeys([values.jiraBoard, ...(values.jiraBoards ?? [])]).map((key) => [
          key,
          [detected],
        ]),
      )
    : (values.jiraProjects ?? {});

  const jiraProjects = keptLinks(links, kept);
  const { jiraProjects: _unchecked, ...rest } = values;

  // Keys whose repositories didn't become projects are dropped, so Settings asks for them.
  await settings.update({
    revision,
    settings: { ...rest, ...(Object.keys(jiraProjects).length ? { jiraProjects } : {}) },
  });
};
