import { dirname, join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import { BACKEND_LOG, VISOR_PROFILE } from '@visor/shared/profile/profile-layout';

import { homeDirectory } from '../runtime/home';

export const profileDirectories = (root: string) => ({
  root,
  chats: join(root, 'chats'),
  agents: join(root, 'agents'),
  councils: join(root, 'councils'),
  memory: join(root, 'memory'),
  scripts: join(root, 'scripts'),
  voice: join(root, 'voice'),
  vault: join(root, 'vault'),
  uploads: join(root, 'uploads'),
  generatedImages: join(root, 'generated-images'),
  framePhotos: join(root, 'frame-photos'),
  frameApp: join(root, 'frame-app'),
  copilotServer: join(root, 'copilot-language-server'),
  providerUsage: join(root, 'provider-usage.json'),
  latestRelease: join(root, 'latest-release.json'),
  ownerPhoto: join(root, 'owner-photo'),
  pushPasses: join(root, 'push-passes'),
  gitAvatars: join(root, 'git-avatars'),
  backendLog: join(root, BACKEND_LOG),
});

export const profilePaths = (database: string) => profileDirectories(dirname(database));

export const sharedProfilePaths = (home = homeDirectory()) => {
  const root = join(home, VISOR_PROFILE);

  return {
    root,
    database: join(root, PROFILE_DATABASE),
    credentials: join(root, 'credentials'),
    launches: join(root, 'launches'),
  };
};
