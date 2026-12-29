import { join, relative } from 'node:path';

import { parseWorktreeList } from '@visor/shared/git/worktree-list';
import { contains } from '@visor/shared/profile/paths.node';
import { FileInVmSchema } from '@visor/shared/projects/project-files';
import type { FileInVm } from '@visor/shared/projects/project-files';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { findGitLocations } from '~/server/code/files/code-access';
import { captureGit } from '~/server/processes/git';
import { createSerial } from '~/server/runtime/serialize';
import { COPY_WORKTREES, vmFolder, vmHere } from '~/server/runtime/vm-folder';
import { readSaved, writeSaved } from '~/server/vm-visors/saved';

import { readFile, removeFile, writeFile } from './checkout';
import type { CheckoutFile } from './checkout';
import { MOST_KEPT } from './given-files';
import type { GivenProjectFiles, TakenProjectFiles } from './given-files';

const LIST_TIMEOUT = 5000;

const HashesSchema = z.array(z.tuple([z.string(), z.string()]));

type Hashes = Map<string, string>;

const hashOf = ({ contents }: CheckoutFile) =>
  new Bun.CryptoHasher('sha256').update(contents).digest('hex');

const locationsOf = async (project: string) => {
  const locations = await findGitLocations(project);

  if (!locations) throw new RequestError('not-found', 'The VM has no copy of this project.');

  return locations;
};

const recordOf = async (project: string) =>
  join((await locationsOf(project)).commonDir, 'visor-project-files.json');

const readRecord = async (path: string) =>
  new Map((await readSaved(path, HashesSchema)).map(([root, hashes]) => [root, new Map(hashes)]));

type Place = { root: string; worktree?: string };

const checkoutsOf = async (project: string): Promise<Place[]> => {
  const { ok, stdout } = await captureGit(['worktree', 'list', '--porcelain'], {
    cwd: project,
    timeout: LIST_TIMEOUT,
  });

  if (!ok) throw new RequestError('unavailable', 'Git couldn’t list the worktrees in the VM.');

  const inside = join(project, COPY_WORKTREES);
  const within = relative((await locationsOf(project)).repoRoot, project);

  return [
    { root: project },
    ...parseWorktreeList(stdout).flatMap(({ path, prunable }) => {
      const worktree = path.slice(inside.length + 1);

      return !prunable && path.startsWith(`${inside}/`) && !worktree.includes('/')
        ? [{ root: join(path, within), worktree }]
        : [];
    }),
  ];
};

type Checkout = { root: string; had: Hashes; usual: Hashes; replaces?: string };

const isAsGiven = (
  found: CheckoutFile | undefined,
  path: string,
  { had, usual, replaces }: Checkout,
  next?: string,
) => {
  if (path === replaces) return true;

  if (!found) return !had.has(path);

  const hash = hashOf(found);

  return hash === next || hash === (had.get(path) ?? usual.get(path));
};

const giveTo = async (
  checkout: Checkout,
  files: ReadonlyMap<string, CheckoutFile>,
  unsent: ReadonlySet<string>,
) => {
  const { root, had, usual } = checkout;
  const given: Hashes = new Map();
  const kept: string[] = [];

  const attempt = async (path: string, change: () => Promise<boolean>) => {
    const changed = await change().catch((error: unknown) => {
      if (error instanceof RequestError) return false;

      throw error;
    });

    if (!changed) kept.push(path);
  };

  for (const [path, file] of files) {
    await attempt(path, async () => {
      const next = hashOf(file);
      const found = await readFile(root, path);
      const asGiven = isAsGiven(found, path, checkout, next);
      const before = had.get(path) ?? usual.get(path);

      if (!asGiven && before) given.set(path, before);

      if (!asGiven) return false;

      if (!found || hashOf(found) !== next) await writeFile(root, path, file);

      given.set(path, next);

      return true;
    });
  }

  for (const [path, hash] of new Map([...usual, ...had])) {
    if (files.has(path)) continue;

    if (unsent.has(path)) {
      given.set(path, hash);
      continue;
    }

    await attempt(path, async () => {
      const found = await readFile(root, path);

      if (!found) return true;

      if (!isAsGiven(found, path, checkout)) {
        given.set(path, hash);

        return false;
      }

      await removeFile(root, path);

      return true;
    });
  }

  return { given, kept };
};

const wantedFrom = async (project: string, { path, worktree }: FileInVm) => {
  const checkout = (await checkoutsOf(project)).find((each) => each.worktree === worktree);

  const file = checkout && (await readFile(checkout.root, path));

  if (!file) throw new RequestError('not-found', 'That file isn’t in the VM any more.');

  return { kept: [], wanted: file.contents.toString('base64') };
};

export const givenPaths = async (project: string) => {
  const found: string[] = [];

  for (const path of (await readRecord(await recordOf(project))).get(project)?.keys() ?? []) {
    if (await readFile(project, path).catch(() => undefined)) found.push(path);
  }

  return found;
};

const take = async ({
  project,
  files,
  unsent,
  replaces,
}: GivenProjectFiles): Promise<TakenProjectFiles> => {
  const path = await recordOf(project);
  const record = await readRecord(path);
  const usual: Hashes = record.get(project) ?? new Map<string, string>();
  const worktrees = `${join(project, COPY_WORKTREES)}/`;
  const next = new Map([...record].filter(([root]) => !root.startsWith(worktrees)));
  const kept: FileInVm[] = [];

  const contents = new Map(
    files.map(({ path, contents, executable }) => [
      path,
      { contents: Buffer.from(contents, 'base64'), executable: executable === true },
    ]),
  );

  for (const { root, ...where } of await checkoutsOf(project)) {
    const checkout = {
      root,
      had: record.get(root) ?? new Map<string, string>(),
      usual,
      ...(replaces && replaces.worktree === where.worktree ? { replaces: replaces.path } : {}),
    };

    const done = await giveTo(checkout, contents, new Set(unsent));

    next.set(root, done.given);
    kept.push(
      ...done.kept
        .map((path) => ({ path, ...where }))
        .filter((file) => FileInVmSchema.safeParse(file).success),
    );
  }

  await writeSaved(path, Object.fromEntries([...next].map(([root, given]) => [root, [...given]])));

  return { kept: kept.slice(0, MOST_KEPT) };
};

export const createProjectFilesInVm = (_core: object) => {
  const inTurn = createSerial();

  return (given: GivenProjectFiles): Promise<TakenProjectFiles> =>
    inTurn(async () => {
      if (!vmHere()?.copy) return { kept: [] };

      if (!contains(vmFolder() ?? '/', given.project)) {
        throw new RequestError('invalid-request', 'That project isn’t in this VM.');
      }

      return given.wants ? wantedFrom(given.project, given.wants) : take(given);
    });
};
