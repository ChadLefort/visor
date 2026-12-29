import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { contains } from '@visor/shared/profile/paths.node';
import { moveProject, MoveProjectSchema } from '@visor/shared/projects/project-order';
import type { ProjectMove } from '@visor/shared/projects/project-order';
import {
  defaultWorktreeDirectory,
  EditProjectSchema,
  ProjectPathSchema,
  ProjectPathsSchema,
  ProjectSetupSchema,
} from '@visor/shared/projects/projects';
import type {
  EditProjectDto,
  Project,
  ProjectMetadata,
  ProjectSetup,
  RefusedProject,
} from '@visor/shared/projects/projects';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import {
  checkOwnerDirectory,
  checkOwnerTarget,
  directoryRefusals,
  realDirectory,
} from '~/server/directories/owner-directories';
import type { DirectoryRules } from '~/server/directories/owner-directories';
import { checkoutOf } from '~/server/git/repository-identity';
import { readPins } from '~/server/pins/pins';
import { pickableFiles, requirePickable } from '~/server/project-files/pickable';
import {
  directoryRepositories,
  isRepository,
  ownsRepository,
} from '~/server/repositories/repositories';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { worktreesOf } from '~/server/runtime/vm-folder';
import { requireVmHolds } from '~/server/vms/holds';

type ProjectEntry = {
  addedAt: string;
  worktreeFolder?: string;
  workflow?: string;
  memoryBudget?: number;
  vm?: string | null;
  files?: string[];
  refused?: string;
  worktreeRefused?: string;
  position?: number;
} & Partial<ProjectMetadata>;

export const ProjectsDoc = defineDoc<{ projects: Record<string, ProjectEntry> }>({
  kind: 'durable.projects',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ projects: {} }),
});

const storedProjects = async (harness: Harness, root: Conversation, context: Context) =>
  (await harness.snapshot(ProjectsDoc, root.id, context))?.projects ?? {};

export const projectDirectories = async (harness: Harness, root: Conversation, context: Context) =>
  Object.entries(await storedProjects(harness, root, context)).flatMap(([path, entry]) =>
    entry.refused ? [] : [path],
  );

const worktreeFolderOf = (entry: ProjectEntry | undefined) =>
  entry && !entry.worktreeRefused ? entry.worktreeFolder : undefined;

export const projectsInVm = async ({ harness, root, context }: FeatureContext, vm: string) => {
  const projects = await storedProjects(harness(), root(), context);

  const inside = Object.entries(projects).flatMap(([path, entry]) =>
    !entry.refused && contains(vm, path) && (path === vm || entry.vm === vm) ? [path] : [],
  );

  const holder = projectHolding(projects, [vm]);

  return inside.length ? inside : holder ? [holder] : [];
};

export const checkoutsOf = (path: string, folder: string | undefined) => [
  ...new Set([path, defaultWorktreeDirectory(path), ...(folder ? [folder] : [])]),
];

const storedEntry = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) => {
  const projects = await storedProjects(harness, root, context);

  return Object.hasOwn(projects, repository) ? projects[repository] : undefined;
};

export const worktreeDirectoryOf = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) =>
  worktreeFolderOf(await storedEntry(harness, root, context, repository)) ??
  worktreesOf(repository);

export const projectCheckoutsOf = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) =>
  checkoutsOf(repository, worktreeFolderOf(await storedEntry(harness, root, context, repository)));

export const projectWorkflowOf = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) => (await storedEntry(harness, root, context, repository))?.workflow;

export const projectVmOf = async (
  harness: Harness,
  root: Conversation,
  context: Context,
  repository: string,
) => (await storedEntry(harness, root, context, repository))?.vm ?? undefined;

export const pickedFilesOf = async (
  { harness, root, context }: FeatureContext,
  repository: string,
) => (await storedEntry(harness(), root(), context, repository))?.files;

type Places = readonly (string | undefined)[];

export const holderOf = (
  projects: readonly { path: string; folders: readonly string[] }[],
  places: Places,
) => {
  const named = places.filter((place): place is string => Boolean(place));
  const exact = named.find((place) => projects.some(({ path }) => path === place));

  if (exact) return exact;

  const holding = projects.flatMap(({ path, folders }) =>
    folders
      .filter((folder) => named.some((place) => contains(folder, place)))
      .map((folder) => ({ path, folder })),
  );

  return holding.toSorted((one, other) => other.folder.length - one.folder.length)[0]?.path;
};

export const projectHolding = (projects: Readonly<Record<string, ProjectEntry>>, places: Places) =>
  holderOf(
    Object.entries(projects).flatMap(([path, entry]) =>
      entry.refused ? [] : [{ path, folders: checkoutsOf(path, worktreeFolderOf(entry)) }],
    ),
    places,
  );

// oxlint-disable-next-line visor/comments -- worktrees made before a refusal still exist on disk
// Every folder a checkout might be in, refused ones too, since worktrees made before the refusal
// are still there.
export const projectCheckouts = async (harness: Harness, root: Conversation, context: Context) =>
  Object.entries(await storedProjects(harness, root, context)).flatMap(([path, entry]) =>
    checkoutsOf(path, entry.worktreeFolder),
  );

export const readProjectDirectories = (feature: FeatureContext) => () =>
  projectDirectories(feature.harness(), feature.root(), feature.context);

export const parseProjectPath = (input: unknown) =>
  parseRequest(ProjectPathSchema, input, 'Choose a repository to add as a project.');

export const parseProjectPaths = (input: unknown) =>
  parseRequest(ProjectPathsSchema, input, 'Choose the repositories to add as projects.');

export const parseMoveProject = (input: unknown) =>
  parseRequest(MoveProjectSchema, input, 'Choose a project and where it goes.');

export const parseEditProject = (input: unknown) =>
  parseRequest(EditProjectSchema, input, 'Choose a display name, bar color and icon.');

export const parseProjectSetup = (input: unknown) =>
  parseRequest(ProjectSetupSchema, input, 'Choose where the project runs and which files it gets.');

const refused = (message: string) => new RequestError('invalid-request', message);

const offeredRepositories = async (directory: string, rules: DirectoryRules) => {
  const real = await realDirectory(directory, rules);
  const refusal = await directoryRefusals(rules);
  const itself = (await ownsRepository(real)) ? [{ path: real, name: basename(real) }] : [];

  return [...itself, ...(await directoryRepositories(real))].filter(
    ({ path }) => refusal(path) === undefined,
  );
};

const projectOf = (path: string, entry: ProjectEntry): Project => {
  const worktreeFolder = worktreeFolderOf(entry);

  return {
    path,
    name: entry.name ?? basename(path),
    color: entry.color ?? 'default',
    icon: entry.icon ?? 'auto',
    ...(worktreeFolder ? { worktreeFolder } : {}),
    ...(entry.worktreeRefused ? { worktreeFolderRefused: entry.worktreeRefused } : {}),
    ...(entry.workflow ? { workflow: entry.workflow } : {}),
    ...(entry.memoryBudget === undefined ? {} : { memoryBudget: entry.memoryBudget }),
    ...(entry.vm === undefined ? {} : { vm: entry.vm }),
    ...(entry.files ? { filesPicked: true } : {}),
  };
};

const byPosition = (a?: number, b?: number) =>
  (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY) || 0;

const usableProjects = (projects: Record<string, ProjectEntry>, pinned: readonly string[]) =>
  Object.entries(projects)
    .flatMap(([path, entry]) =>
      entry.refused
        ? []
        : [
            {
              project: projectOf(path, entry),
              position: entry.position,
              pin: pinned.indexOf(path),
            },
          ],
    )
    .sort(
      (a, b) =>
        Number(a.pin === -1) - Number(b.pin === -1) ||
        byPosition(a.position, b.position) ||
        a.pin - b.pin ||
        a.project.name.localeCompare(b.project.name),
    )
    .map(({ project }) => project);

const pinnedProjects = async (feature: FeatureContext) =>
  (await readPins(feature)).flatMap((pin) => (pin.kind === 'project' ? [pin.path] : []));

export const readNamedProjects = (feature: FeatureContext) => async () =>
  usableProjects(
    await storedProjects(feature.harness(), feature.root(), feature.context),
    await pinnedProjects(feature),
  );

const refusedProjects = (projects: Record<string, ProjectEntry>): RefusedProject[] =>
  Object.entries(projects)
    .flatMap(([path, entry]) =>
      entry.refused ? [{ path, name: entry.name ?? basename(path), reason: entry.refused }] : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name));

const storedRefusal = async (path: string, refusal: (directory: string) => string | undefined) => {
  const real = await realpath(path).catch(() => undefined);

  return real === undefined ? undefined : refusal(real);
};

const worktreeRefusal = (directory: string, rules: DirectoryRules) =>
  checkOwnerTarget(directory, rules).then(
    () => undefined,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

const checkStored = async (feature: FeatureContext, rules: DirectoryRules) => {
  const refusal = await directoryRefusals(rules);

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

  if (changed.length) {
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
  }

  return found.filter(({ refused, worktreeRefused }) => refused || worktreeRefused).length;
};

type ProjectOptions = FeatureContext & { directoryRules: () => DirectoryRules };

const include = (options: ProjectOptions, paths: readonly string[], inVm?: boolean) =>
  options.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, options.root().id);
    const addedAt = new Date().toISOString();

    for (const path of paths) {
      projects[path] ??= {
        addedAt,
        ...(inVm === undefined ? {} : { vm: inVm ? path : null }),
      };
    }
  }, options.context);

const requireRepositoryDirectory = async (options: ProjectOptions, path: string) => {
  const directory = await checkOwnerDirectory(path, options.directoryRules());

  if (!(await isRepository(directory))) throw refused(`${path} isn't a Git repository.`);

  return directory;
};

const addProject = async (options: ProjectOptions, path: string) =>
  include(options, [await requireRepositoryDirectory(options, path)]);

const placeProject = async (options: ProjectOptions, move: ProjectMove) => {
  const pinned = await pinnedProjects(options);

  await options.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, options.root().id);
    const order = usableProjects(projects, pinned).map((project) => project.path);

    if (!order.includes(move.path) || !order.includes(move.target)) {
      throw new RequestError('stale', 'This project is no longer available.');
    }

    const next = moveProject(order, pinned, move);

    if (!next) {
      throw refused('Move a pinned project among the pinned ones, and the rest among the rest.');
    }

    for (const [position, path] of next.entries()) {
      const entry = projects[path];

      if (entry) entry.position = position;
    }
  }, options.context);
};

const editProject = async (options: ProjectOptions, input: EditProjectDto) => {
  if (input.vm) requireVmHolds(input.vm, input.path);

  const worktreeDirectory =
    input.worktreeFolder &&
    (await checkOwnerTarget(input.worktreeFolder, options.directoryRules()));

  await options.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, options.root().id);
    const project = Object.hasOwn(projects, input.path) ? projects[input.path] : undefined;

    if (!project) throw new RequestError('stale', 'This project is no longer available.');

    project.name = input.name.trim();
    project.color = input.color;
    project.icon = input.icon;

    if (worktreeDirectory) project.worktreeFolder = worktreeDirectory;
    else delete project.worktreeFolder;

    if (input.workflow) project.workflow = input.workflow;
    else delete project.workflow;

    if (input.memoryBudget === undefined) delete project.memoryBudget;
    else project.memoryBudget = input.memoryBudget;

    if (input.vm !== undefined) project.vm = input.vm;

    delete project.worktreeRefused;
  }, options.context);
};

const requireStored = async ({ harness, root, context }: FeatureContext, path: string) => {
  const entry = await storedEntry(harness(), root(), context, path);

  if (!entry || entry.refused) {
    throw new RequestError('stale', 'This project is no longer available.');
  }

  return entry;
};

const setUpProject = async (options: ProjectOptions, { path, vm, files }: ProjectSetup) => {
  const entry = await requireStored(options, path);

  if (vm) requireVmHolds(vm, path);

  if (files) await requirePickable(path, files, entry.files);

  await options.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, options.root().id);
    const project = Object.hasOwn(projects, path) ? projects[path] : undefined;

    if (!project) throw new RequestError('stale', 'This project is no longer available.');

    if (vm !== undefined) project.vm = vm;

    if (files) project.files = [...new Set(files)];
  }, options.context);
};

export const leaveVm = (feature: FeatureContext, vm: string) =>
  feature.root().commit(async (tx) => {
    const { projects } = await tx.doc(ProjectsDoc, feature.root().id);

    for (const project of Object.values(projects)) if (project.vm === vm) project.vm = null;
  }, feature.context);

export const checkoutFor = async (feature: FeatureContext, repository: string) =>
  checkoutOf(
    await projectDirectories(feature.harness(), feature.root(), feature.context),
    repository,
  );

export const createProjectActions = (
  options: ProjectOptions & { removeChats: (path: string) => Promise<void> },
) => ({
  readProjects: readNamedProjects(options),
  readRefusedProjects: async () =>
    refusedProjects(await storedProjects(options.harness(), options.root(), options.context)),
  checkStoredProjects: () => checkStored(options, options.directoryRules()),
  addProject: async ({ path }: { path: string }) => {
    await addProject(options, path);

    return { ok: true as const };
  },
  addProjects: async ({ paths, inVm }: { paths: string[]; inVm?: boolean }) => {
    await include(
      options,
      await Promise.all(paths.map((path) => requireRepositoryDirectory(options, path))),
      inVm,
    );

    return { ok: true as const };
  },
  findRepositories: async ({ folder: directory }: { folder: string }) =>
    offeredRepositories(directory, options.directoryRules()),
  editProject: async (input: EditProjectDto) => {
    await editProject(options, input);

    return { ok: true as const };
  },
  readProjectFiles: async ({ path }: { path: string }) =>
    pickableFiles(path, (await requireStored(options, path)).files),
  setUpProject: async (input: ProjectSetup) => {
    await setUpProject(options, input);

    return { ok: true as const };
  },
  moveProject: async (move: ProjectMove) => {
    await placeProject(options, move);

    return { ok: true as const };
  },
  removeProject: async ({ path }: { path: string }) => {
    await options.removeChats(path);
    await options.root().commit(async (tx) => {
      delete (await tx.doc(ProjectsDoc, options.root().id)).projects[path];
    }, options.context);

    return { ok: true as const };
  },
});

export type ProjectActions = ReturnType<typeof createProjectActions>;
