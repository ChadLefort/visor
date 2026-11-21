import type { SettingsValues } from '@visor/shared/settings';
import type { ModelLogin, SetupTool } from '@visor/shared/setup';

import { memoPromise } from '@/server/cache/promises';
import { refreshBackendEnvironment } from '@/server/local-backend/launch';
import { runningBundle } from '@/server/runtime/app-bundle';

import { readAppManifest } from './app-manifest';
import { createModelLogin } from './model-login';
import { checkPermissions } from './permissions';
import { checkSkills, installSkills } from './skills';
import { checkTools, linkTool, type ToolRunner } from './tool-check';

/** How long one round of tool checks answers, so a page's burst of requests runs each once. */
const TOOLS_REUSE_MS = 3_000;

/** What setup reaches outside Visor; the demo and tests swap in fixtures. */
export type SetupOptions = {
  modelLogin?: ModelLogin;
  toolRunner?: ToolRunner;
  refreshEnvironment?: () => Promise<number>;
};

export const createSetup = (
  options: SetupOptions = {},
  readSettings: () => Promise<SettingsValues>,
  signedIn?: (provider: string) => void,
  reloadModels?: () => Promise<void>,
) => {
  const manifest = readAppManifest();
  const bundle = runningBundle();

  // The tools are checked again after TOOLS_REUSE_MS, or at once once a link has been tried.
  const tools = memoPromise(
    () => checkTools({ run: options.toolRunner, manifest, bundled: bundle.tools }),
    { ttlMs: TOOLS_REUSE_MS },
  );

  const models =
    options.modelLogin ??
    createModelLogin({
      ...(manifest ? { allowed: manifest.providers } : {}),
      ...(signedIn ? { signedIn } : {}),
    });

  return {
    models: {
      ...models,
      // Its models leave the pickers at once.
      signOut: async (provider: string) => {
        await models.signOut(provider);
        await reloadModels?.();
      },
    },
    tools: () => tools(),
    linkTool: async (tool: SetupTool) => {
      try {
        return await linkTool(tool, { tools: bundle.tools, manifest });
      } finally {
        tools.clear();
      }
    },
    skills: async () => checkSkills((await readSettings()).skillsRoot, bundle.skills),
    permissions: () => checkPermissions(),
    installSkills: async (names: string[]) =>
      installSkills((await readSettings()).skillsRoot, bundle.skills, names),
    /**
     * What a restart would pick up, without one: the login shell read again, for a token or tool
     * the owner added during setup, then Pi's models loaded again.
     */
    refresh: async () => {
      await (options.refreshEnvironment ?? refreshBackendEnvironment)();
      tools.clear();
      await reloadModels?.();
    },
  };
};
