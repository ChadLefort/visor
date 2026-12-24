import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export const contains = (directory: string, target: string) => {
  const inside = relative(resolve(directory), resolve(target));

  return (
    inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
  );
};

export const abbreviateHome = (path: string, home: string) =>
  contains(home, path) ? join('~', relative(home, path)) : path;
