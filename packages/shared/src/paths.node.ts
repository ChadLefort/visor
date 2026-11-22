import { isAbsolute, relative, resolve, sep } from 'node:path';

/** Whether `folder` is `target` or holds it, by path alone: links aren't followed. */
export const contains = (folder: string, target: string) => {
  // Only `..` itself or a path through it leaves the folder; a name like `..private` is inside.
  const inside = relative(resolve(folder), resolve(target));

  return (
    inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
  );
};
