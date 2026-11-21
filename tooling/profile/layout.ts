import { BUNDLE_ID } from '../../packages/shared/src/desktop-runtime';

/** The Mac app's own folders, named after its bundle id. */
export const MAC_APP_FOLDERS = ['Application Support', 'WebKit', 'Caches'].map(
  (folder) => `Library/${folder}/${BUNDLE_ID}`,
);
