import { BUILD_COMMIT } from '../../packages/shared/src/build-version';
import { BUNDLE_ID } from '../../packages/shared/src/desktop-runtime';

/** Visor's profile and Pi's folders, as paths from home. */
export const VISOR_PROFILE = '.config/visor';

export const PI_FOLDER = '.pi';

export const PI_AGENT = `${PI_FOLDER}/agent`;

/** The Mac app's own folders, named after its bundle id. */
export const MAC_APP_FOLDERS = ['Application Support', 'WebKit', 'Caches'].map(
  (folder) => `Library/${folder}/${BUNDLE_ID}`,
);

/** A backup's name: when it was made, then the build that made it when there is one. */
export const BACKUP_NAME = new RegExp(`^\\d{8}-\\d{6}(?:-${BUILD_COMMIT.source.slice(1, -1)})?$`);
