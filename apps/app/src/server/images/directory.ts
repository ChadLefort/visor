import { join } from 'node:path';

import { profilePaths } from '~/server/database/profile-paths';
import type { Config } from '~/server/runtime/config';

export const generatedImagesDirectory = (config: Config, conversation = '') =>
  join(profilePaths(config.database).generatedImages, conversation);
