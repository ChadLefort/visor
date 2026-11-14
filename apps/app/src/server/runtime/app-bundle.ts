import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/desktop-runtime';

/** What a release build of the Mac app carries beside its server. */
export type AppBundle = { tools?: string; skills?: string; manifest?: string };

/** How the app, or the login agent, hands its bundle to the backend it starts. */
export const bundleEnvironment = ({ tools, skills, manifest }: AppBundle) => ({
  ...(tools ? { VISOR_BUNDLED_TOOLS: tools } : {}),
  ...(skills ? { VISOR_BUNDLED_SKILLS: skills } : {}),
  ...(manifest ? { VISOR_APP_MANIFEST: manifest } : {}),
});

/** The bundle this backend was started with; a checkout has none. */
export const runningBundle = (env = process.env): AppBundle => ({
  tools: env.VISOR_BUNDLED_TOOLS || undefined,
  skills: env.VISOR_BUNDLED_SKILLS || undefined,
  manifest: env.VISOR_APP_MANIFEST || undefined,
});

/** The app's bundle beside its server, which a backend started at login needs just the same. */
export const appBundle = (resourcesPath: string): AppBundle => {
  // Release builds carry these in the app's resources; a checkout has none of them.
  const present = (name: string) => {
    const path = join(resourcesPath, name);

    return existsSync(path) ? path : undefined;
  };

  return {
    tools: present(DESKTOP_RUNTIME.tools),
    skills: present(DESKTOP_RUNTIME.skills),
    manifest: present(DESKTOP_RUNTIME.manifest),
  };
};
