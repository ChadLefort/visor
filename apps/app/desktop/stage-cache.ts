import { homedir } from 'node:os';
import { join } from 'node:path';

import { BUNDLE_ID } from '@visor/shared/build/desktop-runtime';

const caches =
  process.platform === 'darwin'
    ? join(homedir(), 'Library/Caches')
    : (process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'));

/** Hutch's toolchains and CEF outlive each throwaway stage, so builds don't download them again. */
export const stageCache = join(caches, `${BUNDLE_ID}-stage`);

export const hutchHome = join(stageCache, 'hutch');
