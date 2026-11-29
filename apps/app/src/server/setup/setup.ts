import type { SettingsValues } from '@visor/shared/settings';
import type { ModelLogin, PermissionCheck, SetupTool } from '@visor/shared/setup';

import { memoPromise } from '~/server/cache/promises';
import { refreshBackendEnvironment } from '~/server/local-backend/launch';
import { runningBundle } from '~/server/runtime/app-bundle';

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
  /** What macOS lets Visor do; without it, asked of this Mac, its router included. */
  permissions?: () => Promise<PermissionCheck[]>;
};

/** What Visor does around a sign-in beyond Pi's own flow. */
type SetupHooks = {
  signedIn?: (provider: string) => void;
  signedOut?: (provider: string) => Promise<void>;
  /** A line a signed-in provider's card shows, by provider id. */
  notes?: Readonly<Record<string, () => Promise<string | undefined>>>;
  reloadModels?: () => Promise<void>;
};

export const createSetup = (
  options: SetupOptions = {},
  readSettings: () => Promise<SettingsValues>,
  hooks: SetupHooks = {},
) => {
  const { signedIn, signedOut, notes, reloadModels } = hooks;
  const manifest = readAppManifest();
  const bundle = runningBundle();

  const tools = memoPromise(
    () => checkTools({ run: options.toolRunner, manifest, bundled: bundle.tools }),
    { ttlMs: TOOLS_REUSE_MS },
  );

  const models =
    options.modelLogin ??
    createModelLogin({
      ...(manifest ? { allowed: manifest.providers } : {}),
      ...(signedIn ? { signedIn } : {}),
      ...(notes ? { notes } : {}),
    });

  return {
    models: {
      ...models,
      // Its models leave the pickers at once.
      signOut: async (provider: string) => {
        await models.signOut(provider);
        await signedOut?.(provider);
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
    permissions: () => (options.permissions ?? checkPermissions)(),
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
