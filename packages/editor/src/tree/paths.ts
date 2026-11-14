import { copyText } from '@visor/ui/useCopy';

/** The listed files something is or holds, as a file or as a folder. */
export const filesIn = (paths: readonly string[], entry: string) =>
  paths.filter((path) => path === entry || path.startsWith(`${entry}/`));

/** Where a path ends up when `from` moves to `to`. Anything outside it stays. */
export const movedPath = (path: string, from: string, to: string) =>
  path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;

/** The folder a path sits in, which is nothing at the top. */
export const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

export const nameOf = (path: string) => path.split('/').at(-1) ?? path;

export const foldersOf = (paths: readonly string[]) => [
  ...new Set(
    paths.flatMap((path) => {
      const parts = path.split('/').slice(0, -1);

      return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
    }),
  ),
];

/** Only what isn't already inside another of these, since a folder takes what's in it with it. */
export const topMost = (paths: readonly string[]) =>
  paths.filter((path) => !paths.some((other) => path.startsWith(`${other}/`)));

export const copyPath = (path: string) => void copyText(path);

/** The project file a link in a file points at, or nothing for one that goes elsewhere. */
export const linkedPath = (from: string, href: string) => {
  try {
    const { protocol, host, pathname } = new URL(href, `file:///${from}`);

    if (protocol !== 'file:' || host) return undefined;

    return decodeURI(pathname).slice(1) || undefined;
  } catch {
    return undefined;
  }
};

/** A folder's own path as the tree writes it, with its trailing slash, as a plain one. */
export const plainPath = (path: string) => path.replace(/\/$/, '');
