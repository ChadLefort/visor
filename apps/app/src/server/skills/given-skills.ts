import { createHash } from 'node:crypto';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';

import type { Skill } from '@earendil-works/pi-coding-agent';
import { getLogger } from '@logtape/logtape';
import { contains } from '@visor/shared/profile/paths.node';
import { reportOnce } from '@visor/shared/wire';

import { captureGit } from '~/server/processes/git';

import { readSkills } from './catalog';

const logger = getLogger(['visor', 'skills', 'given']);

const MOST_BYTES = 32 * 1024 * 1024;

const KEPT_HERE = /^\.env|\.env(\.|$)/i;

const reportLeftOut = reportOnce();

type GivenFile = { path: string; mode: number; contents: Uint8Array };

type Found = { path: string; real: string; size: number; mode: number };

const keptHere = (path: string) => path.split('/').some((name) => KEPT_HERE.test(name));

const notIgnored = async (directory: string) => {
  const { ok, stdout, stderr } = await captureGit(
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: directory, env: { LC_ALL: 'C' } },
  );

  if (ok) return [...new Set(stdout.split('\0').filter(Boolean))];

  if (stderr.includes('not a git repository (or any')) return undefined;

  throw new Error(`Git couldn’t list ${directory}: ${stderr.trim().slice(-300)}`);
};

const namesIn = async (directory: string, asksGit: boolean) => {
  const children = await readdir(directory);
  const listed = asksGit || children.includes('.git') ? await notIgnored(directory) : undefined;

  return listed ?? children;
};

type Walk = { at?: string; asksGit?: boolean; within: string[]; above?: string[] };

async function* filesIn(
  directory: string,
  { at = '', asksGit = true, within, above = [] }: Walk,
): AsyncGenerator<Found> {
  for (const name of await namesIn(directory, asksGit)) {
    const path = join(at, name).replace(/\/$/, '');
    const here = join(directory, name).replace(/\/$/, '');
    const real = await realpath(here).catch(() => undefined);

    if (!real || keptHere(path) || keptHere(basename(real))) continue;

    if (!within.some((place) => contains(place, real))) continue;

    const info = await stat(real);
    const linked = real !== here;

    if (info.isDirectory() && real !== directory && !above.includes(real)) {
      yield* filesIn(real, { at: path, asksGit: linked, within, above: [...above, directory] });
    }

    if (!info.isFile()) continue;

    const listed = linked ? await notIgnored(dirname(real)) : undefined;

    if (listed && !listed.includes(basename(real))) continue;

    yield { path, real, size: info.size, mode: info.mode & 0o111 ? 0o755 : 0o644 };
  }
}

const filesOf = async (root: string, { filePath }: Skill, room: number) => {
  const directory = await realpath(dirname(filePath));
  const main = basename(filePath);
  const within = [await realpath(filePath)];

  if (main === 'SKILL.md') within.push(directory, await realpath(root));

  const files: GivenFile[] = [];
  let size = 0;

  for await (const found of filesIn(directory, { within })) {
    size += found.size;

    if (size > room) throw new Error(`The skills together are over ${MOST_BYTES} bytes.`);

    files.push({
      path: join(relative(root, dirname(filePath)), found.path),
      mode: found.mode,
      contents: await readFile(found.real),
    });
  }

  return files.some(({ path }) => path === relative(root, filePath)) ? { files, size } : undefined;
};

const versionOf = (files: readonly GivenFile[]) => {
  const hash = createHash('sha256');

  for (const { path, mode, contents } of files) {
    hash.update(JSON.stringify([path, mode, contents.length])).update(contents);
  }

  return hash.digest('hex');
};

export const skillsToGive = async (root: string) => {
  const given: GivenFile[] = [];
  let room = MOST_BYTES;

  for (const skill of await readSkills(root)) {
    try {
      const found = await filesOf(root, skill, room);

      if (!found) continue;

      given.push(...found.files);
      room -= found.size;
    } catch (error) {
      reportLeftOut([skill.filePath], () => {
        logger.warning('VMs don’t get the skill {name}: {error}', { name: skill.name, error });
      });
    }
  }

  const files = given.toSorted((a, b) => (a.path < b.path ? -1 : 1));

  return { version: versionOf(files), files };
};

export type GivenSkills = Awaited<ReturnType<typeof skillsToGive>>;
