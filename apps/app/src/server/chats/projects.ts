import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { type Conversation, defineDoc, type Harness } from '@earendil-works/pi-durable';
import { contains } from '@visor/shared/paths.node';
import {
  defaultWorktreeFolder,
  type EditProjectDto,
  EditProjectSchema,
  type ProjectMetadata,
  ProjectPathSchema,
  ProjectPathsSchema,
} from '@visor/shared/projects';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import type { Project, RefusedProject } from '@visor/shared/types';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import {
  checkOwnerFolder,
  checkOwnerTarget,
  folderRefusals,
  type FolderRules,
  realFolder,
} from '~/server/folders/owner-folders';
import {
  folderRepositories,
  isRepository,
  ownsRepository,
} from '~/server/repositories/repositories';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { checkoutOf } from './repository-identity';

type ProjectEntry = {
  addedAt: string;
  worktreeFolder?: string;
  workflow?: string;
  refused?: string;
  worktreeRefused?: string;
} & Partial<ProjectMetadata>;

export const ProjectsDoc = defineDoc<{ projects: Record<string, ProjectEntry> }>({
  kind: 'durable.projects',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ projects: {} }),
});

const storedProjects = async (harness: Harness, root: Conversation, context: Context) =>
  (await harness.snapshot(ProjectsDoc, root.id, context))?.projects ?? {};

export const projectFolders = async (harness: Harness, root: Conversation, context: Context) =>
  Object.entries(await storedProjects(harness, root, context)).flatMap(([path, entry]) =>
    entry.refused ? [] : [path],
  );

/**
 * Where a repository's worktrees go: its project's own folder, or else the one beside it. That one
 * sits next to a folder the rules took as a project, so it needs no check of its own.
 */
export const worktreeFolderOf = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) => {
  const projects = await storedProjects(harness, root, context);
  const entry = Object.hasOwn(projects, repository) ? projects[repository] : undefined;

  return (
    (entry && !entry.worktreeRefused && entry.worktreeFolder) || defaultWorktreeFolder(repository)
  );
};

export const projectWorkflowOf = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) => {
  const projects = await storedProjects(harness, root, context);

  return Object.hasOwn(projects, repository) ? projects[repository]?.workflow : undefined;
};

export const projectHolding = (
  projects: Readonly<Record<string, ProjectEntry>>,
  places: readonly (string | undefined)[],
) => {
  const usable = Object.entries(projects).filter(([, entry]) => !entry.refused);
  const named = places.filter((place): place is string => Boolean(place));
  const exact = named.find((place) => usable.some(([path]) => path === place));

  if (exact) return exact;

  const holds = ([path, entry]: [string, ProjectEntry], place: string) =>
    contains(path, place) ||
    contains(
      (!entry.worktreeRefused && entry.worktreeFolder) || defaultWorktreeFolder(path),
      place,
    );

  return usable.find((project) => named.some((place) => holds(project, place)))?.[0];
};

export const projectCheckouts = async (harness: Harness, root: Conversation, context: Context) =>
  Object.entries(await storedProjects(harness, root, context)).flatMap(
    ([path, { worktreeFolder }]) => [
      path,
      defaultWorktreeFolder(path),
      ...(worktreeFolder ? [worktreeFolder] : []),
    ],
  );

export const readProjectFolders = (feature: FeatureContext) => () =>
  projectFolders(feature.harness(), feature.root(), feature.context);

export const parseProjectPath = (input: unknown) =>
  parseRequest(ProjectPathSchema, input, 'Choose a repository to add as a project.');

export const parseProjectPaths = (input: unknown) =>
  parseRequest(ProjectPathsSchema, input, 'Choose the repositories to add as projects.');

export const parseEditProject = (input: unknown) =>
  parseRequest(EditProjectSchema, input, 'Choose a display name, bar color and icon.');

const refused = (message: string) => new WorkflowControlError('invalid-request', message);

const allowedPaths = async (paths: readonly string[], rules: FolderRules) => {
  const refusal = await folderRefusals(rules);

  const allowed = await Promise.all(
    paths.map(async (path) => {
      const real = await realpath(path).catch(() => undefined);

      return real !== undefined && refusal(real) === undefined;
    }),
  );

  return paths.filter((_, index) => allowed[index]);
};

// A folder may be scanned wherever it is, but only what could be added is offered.
// A folder that is a repository itself comes first, so picking the repository there still offers it.
const offeredRepositories = async (folder: string, rules: FolderRules) => {
  const real = await realFolder(folder, rules);
  const refusal = await folderRefusals(rules);
  const itself = (await ownsRepository(real)) ? [{ path: real, name: basename(real) }] : [];

  return [...itself, ...(await folderRepositories(real))].filter(
    ({ path }) => refusal(path) === undefined,
  );
};

const projectOf = (path: string, entry: ProjectEntry): Project => ({
  path,
  name: entry.name ?? basename(path),
  color: entry.color ?? 'default',
  icon: entry.icon ?? 'auto',
  ...(entry.worktreeFolder && !entry.worktreeRefused
    ? { worktreeFolder: entry.worktreeFolder }
    : {}),
  ...(entry.worktreeRefused ? { worktreeFolderRefused: entry.worktreeRefused } : {}),
  ...(entry.workflow ? { workflow: entry.workflow } : {}),
});

const usableProjects = (projects: Record<string, ProjectEntry>) =>
  Object.entries(projects)
    .flatMap(([path, entry]) => (entry.refused ? [] : [projectOf(path, entry)]))
    .sort((a, b) => a.name.localeCompare(b.name));

export const readNamedProjects = (feature: FeatureContext) => async () =>
  usableProjects(await storedProjects(feature.harness(), feature.root(), feature.context));

const refusedProjects = (projects: Record<string, ProjectEntry>): RefusedProject[] =>
  Object.entries(projects)
    .flatMap(([path, entry]) =>
      entry.refused ? [{ path, name: entry.name ?? basename(path), reason: entry.refused }] : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name));

// Why the rules refuse a stored folder, if they do. One that's gone isn't refused: it may be back.
const storedRefusal = async (path: string, refusal: (folder: string) => string | undefined) => {
  const real = await realpath(path).catch(() => undefined);

  return real === undefined ? undefined : refusal(real);
};

const worktreeRefusal = (folder: string, rules: FolderRules) =>
  checkOwnerTarget(folder, rules).then(
    () => undefined,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

const checkStored = async (feature: FeatureContext, rules: FolderRules) => {
  const refusal = await folderRefusals(rules);

  const stored = Object.entries(
    await storedProjects(feature.harness(), feature.root(), feature.context),
  );

  const found = await Promise.all(
    stored.map(async ([path, entry]) => ({
      path,
      refused: await storedRefusal(path, refusal),
      worktreeRefused: entry.worktreeFolder && (await worktreeRefusal(entry.worktreeFolder, rules)),
    })),
  );

  const current = new Map(stored);

  const changed = found.filter(
    ({ path, refused, worktreeRefused }) =>
      current.get(path)?.refused !== refused ||
      current.get(path)?.worktreeRefused !== (worktreeRefused || undefined),
  );

  if (changed.length)
    await feature.root().commit(async (tx) => {
      const { projects } = await tx.doc(ProjectsDoc, feature.root().id);

      for (const { path, refused, worktreeRefused } of changed) {
        const entry = Object.hasOwn(projects, path) ? projects[path] : undefined;

        if (!entry) continue;

        if (refused) entry.refused = refused;
        else delete entry.refused;

        if (worktreeRefused) entry.worktreeRefused = worktreeRefused;
        else delete entry.worktreeRefused;
      }
    }, feature.context);

  return found.filter(({ refused, worktreeRefused }) => refused || worktreeRefused).length;
};

type ProjectOptions = FeatureContext & { folderRules: () => FolderRules };

const include = (options: ProjectOptions, paths: readonly string[]) =>
  options.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, options.root().id);
    const addedAt = new Date().toISOString();

    for (const path of paths) projects[path] ??= { addedAt };
  }, options.context);

const requireRepositoryFolder = async (options: ProjectOptions, path: string) => {
  const folder = await checkOwnerFolder(path, options.folderRules());

  if (!(await isRepository(folder))) throw refused(`${path} isn't a Git repository.`);

  return folder;
};

const addProject = async (options: ProjectOptions, path: string) =>
  include(options, [await requireRepositoryFolder(options, path)]);

const editProject = async (options: ProjectOptions, input: EditProjectDto) => {
  const worktreeFolder =
    input.worktreeFolder && (await checkOwnerTarget(input.worktreeFolder, options.folderRules()));

  await options.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, options.root().id);
    const project = Object.hasOwn(projects, input.path) ? projects[input.path] : undefined;

    if (!project) throw new WorkflowControlError('stale', 'This project is no longer available.');

    project.name = input.name.trim();
    project.color = input.color;
    project.icon = input.icon;

    if (worktreeFolder) project.worktreeFolder = worktreeFolder;
    else delete project.worktreeFolder;

    if (input.workflow) project.workflow = input.workflow;
    else delete project.workflow;

    delete project.worktreeRefused;
  }, options.context);
};

export const checkoutFor = async (feature: FeatureContext, repository: string) =>
  checkoutOf(await projectFolders(feature.harness(), feature.root(), feature.context), repository);

/**
 * The project actions. A project's folder, and any worktree folder of its own, follow the rules a
 * chat's folder does: no home folder, hidden folder, system folder or Visor's own data, so no task
 * works where settings, secrets or Visor's database live.
 */
export const createProjectActions = (
  options: ProjectOptions & { removeChats: (path: string) => Promise<void> },
) => ({
  readProjects: async () =>
    usableProjects(await storedProjects(options.harness(), options.root(), options.context)),
  readRefusedProjects: async () =>
    refusedProjects(await storedProjects(options.harness(), options.root(), options.context)),
  /**
   * Notes which stored folders the rules refuse, once at startup, as one stored before them may
   * be. Nothing is removed: that's the owner's choice, since removing a project removes its chats.
   */
  checkStoredProjects: () => checkStored(options, options.folderRules()),
  addProject: async ({ path }: { path: string }) => {
    await addProject(options, path);

    return { ok: true as const };
  },
  addProjects: async ({ paths }: { paths: string[] }) => {
    await include(
      options,
      await Promise.all(paths.map((path) => requireRepositoryFolder(options, path))),
    );

    return { ok: true as const };
  },
  includeProjects: async (paths: readonly string[]) => {
    const kept = await allowedPaths(paths, options.folderRules());

    await include(options, kept);

    return kept;
  },
  findRepositories: async ({ folder }: { folder: string }) =>
    offeredRepositories(folder, options.folderRules()),
  editProject: async (input: EditProjectDto) => {
    await editProject(options, input);

    return { ok: true as const };
  },
  // Removing a project removes its chats from the app; the folder and worktrees stay on disk.
  removeProject: async ({ path }: { path: string }) => {
    await options.removeChats(path);
    await options.root().commit(async (tx) => {
      delete (await tx.doc(ProjectsDoc, options.root().id)).projects[path];
    }, options.context);

    return { ok: true as const };
  },
});

export type ProjectActions = ReturnType<typeof createProjectActions>;
