import { isAbsolute, relative, resolve, sep } from 'node:path';

export const contains = (directory: string, target: string) => {
  // oxlint-disable-next-line visor/comments
  // Only `..` itself or a path through it leaves the directory; a name like `..private` is inside.
  const inside = relative(resolve(directory), resolve(target));

  return (
    inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
  );
};
