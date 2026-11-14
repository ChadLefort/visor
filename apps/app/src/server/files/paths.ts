import { isAbsolute, relative, resolve, sep } from 'node:path';

/** Whether `target` is `folder` or inside it, by path alone: links aren't followed. */
export const within = (folder: string, target: string) => {
  const inside = relative(resolve(folder), resolve(target));

  return (
    inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
  );
};
