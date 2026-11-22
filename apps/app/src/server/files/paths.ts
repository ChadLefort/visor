import { join, relative } from 'node:path';

import { contains } from '@visor/shared/paths.node';

/** `path` with a leading `~` read as `home`. */
export const expandHome = (path: string, home: string) =>
  path === '~' || path.startsWith('~/') ? join(home, path.slice(1)) : path;

/** `path` as the owner reads it: under `home` it starts with `~`. */
export const abbreviateHome = (path: string, home: string) =>
  contains(home, path) ? join('~', relative(home, path)) : path;
