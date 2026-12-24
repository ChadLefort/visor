import { open, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';

import { createPromiseCache } from '~/server/cache/promises';
import { sniffImageType } from '~/server/images/sniff';
import { captureGit } from '~/server/processes/git';

// Raster icons cannot load scripts or remote resources from a project's SVG.
const ICON_NAMES = [
  'favicon.ico',
  'favicon.png',
  'icon.png',
  'apple-touch-icon.png',
  'favicon.webp',
  'favicon.gif',
  'favicon.jpg',
  'favicon.jpeg',
  'icon.webp',
  'icon.jpg',
  'icon.jpeg',
];

const ICON_DIRECTORIES = [
  '',
  'public/',
  'static/',
  'src/app/',
  'app/',
  'assets/',
  'src/',
  'public/icons/',
  'static/icons/',
  'assets/icons/',
];

const MAX_ICON_BYTES = 256 * 1024;
const MAX_ICON_CANDIDATES = 64;
const MAX_ICON_DEPTH = 8;

type IconCandidate = { path: string; rank: number[] };

const iconCandidate = (path: string): IconCandidate | undefined => {
  const parts = path.split('/');

  if (
    parts.length > MAX_ICON_DEPTH ||
    parts.some((part) => !part || part === '.' || part === '..')
  ) {
    return undefined;
  }

  const name = parts.at(-1) ?? '';
  const nameRank = ICON_NAMES.indexOf(name);

  if (nameRank < 0) return undefined;

  const directory = parts.slice(0, -1).join('/');
  const rootRank = ICON_DIRECTORIES.indexOf(directory ? `${directory}/` : '');

  if (rootRank >= 0) return { path, rank: [0, rootRank, nameRank] };

  const nested = /^(.+?)\/(public|static|assets|src\/app|app|src)(?:\/icons)?$/.exec(directory);

  if (!nested) return undefined;

  const directoryRank = ICON_DIRECTORIES.indexOf(`${nested[2]}/`);
  const workspaceRank = ['apps', 'packages'].indexOf(parts[0] ?? '');

  return {
    path,
    rank: [1, workspaceRank < 0 ? 2 : workspaceRank, directoryRank, parts.length, nameRank],
  };
};

const iconCandidates = (indexed: readonly { path: string }[]) =>
  [...new Set(indexed.map((file) => file.path))]
    .flatMap((path) => {
      const candidate = iconCandidate(path);

      return candidate ? [candidate] : [];
    })
    .sort((left, right) => {
      for (let index = 0; index < left.rank.length; index++) {
        const difference = (left.rank[index] ?? 0) - (right.rank[index] ?? 0);

        if (difference) return difference;
      }

      if (left.path === right.path) return 0;

      return left.path < right.path ? -1 : 1;
    })
    .slice(0, MAX_ICON_CANDIDATES);

const readProjectIcon = async (directory: string, indexed: readonly { path: string }[]) => {
  const root = await realpath(directory);

  for (const { path } of iconCandidates(indexed)) {
    const icon = await (async () => {
      const target = await realpath(join(root, path));

      if (!target.startsWith(`${root}${sep}`)) return undefined;

      const file = await open(target, 'r');

      try {
        const info = await file.stat();

        if (!info.isFile() || info.size > MAX_ICON_BYTES) return undefined;

        const buffer = Buffer.alloc(MAX_ICON_BYTES + 1);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);

        if (bytesRead > MAX_ICON_BYTES) return undefined;

        const bytes = buffer.subarray(0, bytesRead);
        const type = sniffImageType(bytes);

        return type ? { bytes, type } : undefined;
      } finally {
        await file.close();
      }
    })().catch(() => undefined);

    if (icon) return icon;
  }

  return undefined;
};

const ICON_MS = 5 * 60_000;
const ICON_LIMIT = 200;
const GIT_TIMEOUT_MS = 5000;

/**
 * The icon files a project has that Git would show, tracked or new and never ignored, found without
 * an FFF index: the sidebar asks for every project, and opening an index for each would push out
 * the ones the Code view has open.
 */
const iconFiles = async (directory: string) => {
  const { ok, stdout } = await captureGit(
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ...ICON_NAMES.map((name) => `:(glob)**/${name}`),
    ],
    {
      cwd: directory,
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    },
  );

  if (!ok) throw new Error('git ls-files failed.');

  return stdout
    .split('\0')
    .filter(Boolean)
    .map((path) => ({ path }));
};

const readVersionedIcon = async (directory: string) => {
  const icon = await readProjectIcon(directory, await iconFiles(directory));

  return icon && { ...icon, version: Bun.hash(icon.bytes).toString(36) };
};

export const createProjectIcons = (limit = ICON_LIMIT) => {
  const icons = createPromiseCache<string, Awaited<ReturnType<typeof readVersionedIcon>>>({
    ttlMs: ICON_MS,
    maxEntries: limit,
    cacheErrors: true,
    lastGood: true,
  });

  const read = (directory: string) => icons.read(directory, () => readVersionedIcon(directory));

  return {
    read,
    lastKnown: async (directory: string) => {
      const reading = read(directory);
      const last = icons.last(directory);

      return last ? last.value : reading;
    },
  };
};
