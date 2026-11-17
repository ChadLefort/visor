import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Whether `folder` is `target` or holds it, by path alone: links aren't followed. */
export const contains = (folder: string, target: string) => {
  // Only `..` itself or a path through it leaves the folder; a name like `..private` is inside.
  const inside = relative(resolve(folder), resolve(target));

  return (
    inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
  );
};

/** `path` with a leading `~` read as `home`. */
export const expandHome = (path: string, home: string) =>
  path === '~' || path.startsWith('~/') ? join(home, path.slice(1)) : path;

/** `path` as the owner reads it: under `home` it starts with `~`. */
export const abbreviateHome = (path: string, home: string) =>
  contains(home, path) ? join('~', relative(home, path)) : path;
