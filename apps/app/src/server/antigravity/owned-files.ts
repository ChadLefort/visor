import { join } from 'node:path';

import { contains } from '@visor/shared/profile/paths.node';

import { canonicalPath } from '~/server/files/access';
import { homeDirectory } from '~/server/runtime/home';

// Antigravity's terms keep other software from changing its runtime, login or conversations.
const OWNED = ['.local/opt/agy-acp', '.local/bin/agy_acp_server.par', '.gemini/antigravity-acp'];

export const ANTIGRAVITY_OWNED =
  "That's Antigravity's own runtime or sign-in, which Google's terms keep other software from changing.";

export const antigravityOwns = (path: string) =>
  OWNED.some((owned) => {
    const place = join(homeDirectory(), owned);

    return contains(place, path) || contains(canonicalPath(place), path);
  });
