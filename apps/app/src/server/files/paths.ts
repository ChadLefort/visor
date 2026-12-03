import { join, relative } from 'node:path';

import { contains } from '@visor/shared/profile/paths.node';

export const expandHome = (path: string, home: string) =>
  path === '~' || path.startsWith('~/') ? join(home, path.slice(1)) : path;

export const abbreviateHome = (path: string, home: string) =>
  contains(home, path) ? join('~', relative(home, path)) : path;
