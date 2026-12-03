import { isAbsolute, relative, resolve, sep } from 'node:path';

export const contains = (directory: string, target: string) => {
  const inside = relative(resolve(directory), resolve(target));

  return (
    inside === '' || (!isAbsolute(inside) && inside !== '..' && !inside.startsWith(`..${sep}`))
  );
};
