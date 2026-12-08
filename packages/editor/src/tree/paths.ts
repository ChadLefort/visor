import { copyText } from '@visor/ui/controls/useCopy';

export const filesIn = (paths: readonly string[], entry: string) =>
  paths.filter((path) => path === entry || path.startsWith(`${entry}/`));

export const movedPath = (path: string, from: string, to: string) =>
  path === from || path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;

export const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

export const nameOf = (path: string) => path.split('/').at(-1) ?? path;

export const splitPath = (path: string) => {
  const slash = path.lastIndexOf('/');

  return { name: path.slice(slash + 1), directory: path.slice(0, slash + 1) };
};

export const directoriesOf = (paths: readonly string[]) => [
  ...new Set(
    paths.flatMap((path) => {
      const parts = path.split('/').slice(0, -1);

      return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
    }),
  ),
];

export const topMost = (paths: readonly string[]) =>
  paths.filter((path) => !paths.some((other) => path.startsWith(`${other}/`)));

export const copyPath = (path: string) => void copyText(path);

export const linkedPath = (from: string, href: string) => {
  try {
    const { protocol, host, pathname } = new URL(href, `file:///${from}`);

    if (protocol !== 'file:' || host) return undefined;

    return decodeURI(pathname).slice(1) || undefined;
  } catch {
    return undefined;
  }
};

export const plainPath = (path: string) => path.replace(/\/$/, '');
