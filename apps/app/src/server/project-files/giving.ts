import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { contains } from '@visor/shared/profile/paths.node';
import type { BothVersions, FileInVm, FilesInVm } from '@visor/shared/projects/project-files';
import { RequestError } from '@visor/shared/responses';

import { pickedFilesOf, projectsInVm } from '~/server/chats/projects';
import { canonicalPath } from '~/server/files/access';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { serialize } from '~/server/runtime/serialize';
import { answerOf } from '~/server/vm-visors/answers';
import type { Guest } from '~/server/vm-visors/guest';
import { GUEST_PROJECT_FILES_PATH } from '~/server/vm-visors/guest-route';

import { readFileOrInnerLink, writeFile } from './checkout';
import { MOST_BYTES, TakenProjectFilesSchema } from './given-files';
import type { GivenProjectFiles } from './given-files';

const logger = getLogger(['visor', 'project-files']);

const SETTLE_MS = 300;

type Request = Guest['request'];

const put = async (request: Request, given: GivenProjectFiles) => {
  const answer = TakenProjectFilesSchema.safeParse(
    await answerOf(
      await request(GUEST_PROJECT_FILES_PATH, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(given),
      }),
    ),
  );

  if (answer.success) return answer.data;

  throw new RequestError('unavailable', 'The VM’s Visor gave an answer Visor can’t read.');
};

const placeIn = (vm: string, project: string) => (contains(vm, project) ? project : vm);

const readPicked = async (project: string, picked: readonly string[]) => {
  await stat(project);

  const files: GivenProjectFiles['files'] = [];
  const refused: { path: string; reason: string }[] = [];
  let bytes = 0;

  for (const path of picked) {
    try {
      const file = await readFileOrInnerLink(project, path);

      if (!file) continue;

      if (bytes + file.contents.length > MOST_BYTES) {
        throw new RequestError(
          'invalid-request',
          `The files together are over ${MOST_BYTES / 1024 / 1024} MB.`,
        );
      }

      bytes += file.contents.length;

      files.push({
        path,
        contents: file.contents.toString('base64'),
        ...(file.executable ? { executable: true } : {}),
      });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;

      refused.push({ path, reason: error.message });
    }
  }

  return { files, refused };
};

const realPlace = (path: string) => {
  try {
    return canonicalPath(path);
  } catch {
    return path;
  }
};

const watchFiles = (paths: readonly string[], changed: () => void) => {
  const names = new Map<string, Set<string>>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  for (const path of paths.flatMap((path) => [path, realPlace(path)])) {
    const directory = dirname(path);

    names.set(directory, (names.get(directory) ?? new Set()).add(basename(path)));
  }

  const watchers = [...names].flatMap(([directory, files]): FSWatcher[] => {
    try {
      const watcher = watch(directory, { persistent: false }, (_event, name) => {
        if (name && !files.has(name)) return;

        clearTimeout(timer);
        timer = setTimeout(changed, SETTLE_MS);
      });

      watcher.on('error', () => watcher.close());

      return [watcher];
    } catch {
      return [];
    }
  });

  return () => {
    clearTimeout(timer);

    for (const watcher of watchers) watcher.close();
  };
};

type Following = { guest: Guest; stops: Map<string, () => void> };

const createGiver = (late: FeatureContext) => {
  const connected = new Map<string, Following>();
  const states = new Map<string, FilesInVm>();
  const stateKey = (vm: string, project: string) => JSON.stringify([vm, project]);

  const rewatch = (vm: string, project: string, picked: readonly string[]) => {
    const following = connected.get(vm);

    if (!following) return;

    following.stops.get(project)?.();
    following.stops.set(
      project,
      watchFiles(
        picked.map((path) => join(project, path)),
        () => void pass(vm, project),
      ),
    );
  };

  const giveNow = async (
    vm: string,
    { request }: Pick<Guest, 'request'>,
    project: string,
    replaces?: FileInVm,
  ) => {
    const picked = await pickedFilesOf(late, project);

    if (!picked) return;

    rewatch(vm, project, picked);

    const { files, refused } = await readPicked(project, picked);

    for (const { path, reason } of refused) {
      logger.warning('Didn’t copy {path} of {project} into its VM: {reason}', {
        path,
        project,
        reason,
      });
    }

    const { kept } = await put(request, {
      project: placeIn(vm, project),
      files,
      unsent: refused.map(({ path }) => path),
      ...(replaces ? { replaces } : {}),
    });

    states.set(stateKey(vm, project), { kept });
  };

  const give = (...given: Parameters<typeof giveNow>) =>
    serialize(`project-files ${given[0]}`, () => giveNow(...given));

  const pass = async (vm: string, project: string) => {
    const following = connected.get(vm);

    if (!following) return;

    await give(vm, following.guest, project).catch((error: unknown) => {
      logger.warning('Couldn’t give the VM at {vm} the files of {project}: {error}', {
        vm,
        project,
        error,
      });
    });
  };

  const passAll = async (vm: string) => {
    for (const project of await projectsInVm(late, vm)) await pass(vm, project);
  };

  const read = (vm: string, project: string): FilesInVm =>
    states.get(stateKey(vm, project)) ?? { kept: [] };

  return { connected, give, pass, passAll, read };
};

export const createProjectFiles = ({ late }: { late: FeatureContext }) => {
  const { connected, give, pass, passAll, read } = createGiver(late);

  const requireConnected = async (vm: string, project: string) => {
    if (!(await projectsInVm(late, vm)).includes(project)) {
      throw new RequestError('not-found', 'That project isn’t in this VM.');
    }

    const following = connected.get(vm);

    if (following) return following.guest;

    throw new RequestError('vm-stopped', 'This VM isn’t running. Start it first.');
  };

  const inVm = async (vm: string, project: string, file: FileInVm) => {
    const guest = await requireConnected(vm, project);

    if (!(await pickedFilesOf(late, project))?.includes(file.path)) {
      throw new RequestError('invalid-request', 'That file isn’t one of the project’s files.');
    }

    return {
      guest,
      contents: async () => {
        const { wanted } = await put(guest.request, {
          project: placeIn(vm, project),
          files: [],
          wants: file,
        });

        if (wanted === undefined) {
          throw new RequestError('not-found', 'That file isn’t in the VM any more.');
        }

        return Buffer.from(wanted, 'base64');
      },
    };
  };

  return {
    give: (vm: string, guest: Pick<Guest, 'request'>, project: string) => give(vm, guest, project),
    follow: (vm: string, guest: Guest) => {
      const following: Following = { guest, stops: new Map() };

      connected.set(vm, following);
      passAll(vm).catch((error: unknown) => {
        logger.warning('Couldn’t read the projects of the VM at {vm}: {error}', { vm, error });
      });

      return () => {
        if (connected.get(vm) === following) connected.delete(vm);

        for (const stop of following.stops.values()) stop();
      };
    },
    picked: (project: string) => {
      for (const vm of connected.keys()) {
        projectsInVm(late, vm)
          .then((projects) => (projects.includes(project) ? pass(vm, project) : undefined))
          .catch((error: unknown) => {
            logger.warning('Couldn’t read the projects of the VM at {vm}: {error}', { vm, error });
          });
      }
    },
    read,
    both: async (vm: string, project: string, file: FileInVm): Promise<BothVersions> => {
      const theirs = await (await inVm(vm, project, file)).contents();
      const mine = await readFileOrInnerLink(project, file.path);

      return { mine: mine?.contents.toString() ?? '', theirs: theirs.toString() };
    },
    keepFromVm: async (vm: string, project: string, file: FileInVm) => {
      const { guest, contents } = await inVm(vm, project, file);

      await writeFile(project, file.path, { contents: await contents(), executable: false });
      await give(vm, guest, project);

      return read(vm, project);
    },
    keepMine: async (vm: string, project: string, file: FileInVm) => {
      const { guest } = await inVm(vm, project, file);

      await give(vm, guest, project, file);

      return read(vm, project);
    },
  };
};

export type ProjectFiles = ReturnType<typeof createProjectFiles>;
