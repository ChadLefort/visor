import { dirname, join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/desktop-runtime';
import { VISOR_PROFILE } from '@visor/shared/profile-layout';

import { homeDirectory } from '../runtime/home';

// The sandbox and the services use the same private profile layout.
export const profileFolders = (root: string) => ({
  root,
  chats: join(root, 'chats'),
  /** The owner's subagent definitions, read beside the Agents directory setting's. */
  agents: join(root, 'agents'),
  /** The owner's council definitions, read after Pi's prompts. */
  councils: join(root, 'councils'),
  memory: join(root, 'memory'),
  scripts: join(root, 'scripts'),
  voice: join(root, 'voice'),
  vault: join(root, 'vault'),
  uploads: join(root, 'uploads'),
  generatedImages: join(root, 'generated-images'),
  /** The wall frame's photos from Immich, resized once and kept. */
  framePhotos: join(root, 'frame-photos'),
  /** The frame app's APK the owner gave Visor to send frames, replaced by the next. */
  frameApp: join(root, 'frame-app'),
  copilotServer: join(root, 'copilot-language-server'),
  providerUsage: join(root, 'provider-usage.json'),
  ownerPhoto: join(root, 'owner-photo'),
  /** One-use passes that let the owner's Git panel push the default branch from a worktree. */
  pushPasses: join(root, 'push-passes'),
  /** The author pictures the Git panel serves, fetched from GitHub once a week. */
  gitAvatars: join(root, 'git-avatars'),
});

export const profilePaths = (database: string) => profileFolders(dirname(database));

/** The private profile every Visor on this machine shares, unless it's given another root. */
export const sharedProfilePaths = (home = homeDirectory()) => {
  const root = join(home, VISOR_PROFILE);

  return {
    root,
    database: join(root, PROFILE_DATABASE),
    settings: join(root, 'config.json'),
    credentials: join(root, 'credentials'),
    launches: join(root, 'launches'),
  };
};
