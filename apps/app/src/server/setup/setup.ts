import type { SettingsValues } from '@visor/shared/settings/settings';
import type { ModelLogin, PermissionCheck, SetupTool } from '@visor/shared/setup';

import { memoPromise } from '~/server/cache/promises';
import { refreshBackendEnvironment } from '~/server/local-backend/launch';
import { runningBundle } from '~/server/runtime/app-bundle';

import { readAppManifest } from './app-manifest';
import { createModelLogin } from './model-login';
import { checkPermissions } from './permissions';
import { createSkillManager } from './skills';
import type { createCliSkills } from './skills';
import { checkTools, linkTool } from './tool-check';
import type { ToolRunner } from './tool-check';

/** How long one round of tool checks answers, so a page's burst of requests runs each once. */
const TOOLS_REUSE_MS = 3000;

export type SetupOptions = {
  modelLogin?: ModelLogin;
  toolRunner?: ToolRunner;
  refreshEnvironment?: () => Promise<number>;
  permissions?: () => Promise<PermissionCheck[]>;
};

type SetupHooks = {
  signedIn?: (provider: string) => void;
  signedOut?: (provider: string) => Promise<void>;
  notes?: Readonly<Record<string, () => Promise<string | undefined>>>;
  reloadModels?: () => Promise<void>;
  cliSkills?: ReturnType<typeof createCliSkills>;
};

export const createSetup = (
  options: SetupOptions = {},
  readSettings: () => Promise<SettingsValues>,
  hooks: SetupHooks = {},
) => {
  const { signedIn, signedOut, notes, reloadModels, cliSkills } = hooks;
  const manifest = readAppManifest();
  const bundle = runningBundle();
  const skills = createSkillManager(bundle.skills, cliSkills);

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
    skills: async () => skills.check((await readSettings()).skillsRoot),
    permissions: () => (options.permissions ?? checkPermissions)(),
    installSkills: async (names: string[], force?: boolean) =>
      skills.install((await readSettings()).skillsRoot, names, force),
    removeSkills: async (names: string[], force?: boolean) =>
      skills.remove((await readSettings()).skillsRoot, names, force),
    refresh: async () => {
      await (options.refreshEnvironment ?? refreshBackendEnvironment)();
      tools.clear();
      await reloadModels?.();
    },
  };
};
