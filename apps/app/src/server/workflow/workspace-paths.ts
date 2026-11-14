import { homeDirectory } from '@/server/runtime/home';

export const expandHome = (path: string) =>
  path === '~' || path.startsWith('~/') ? `${homeDirectory()}${path.slice(1)}` : path;
