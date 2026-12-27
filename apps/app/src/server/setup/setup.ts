import type { SettingsValues } from '@visor/shared/settings/settings';
import type { ModelLogin, PermissionCheck, SetupTool } from '@visor/shared/setup/setup';

import { memoPromise, within } from '~/server/cache/promises';
import { refreshBackendEnvironment } from '~/server/local-backend/launch';
import { runningBundle } from '~/server/runtime/app-bundle';

import { createModelLogin } from './model-login';
import { checkPermissions } from './permissions';
import { createSkillManager } from './skills';
import type { createCliSkills } from './skills';
import { checkTools, linkTool } from './tool-check';
import type { ToolRunner } from './tool-check';

const TOOLS_REUSE_MS = 3000;
const CLAUDE_MODELS_WAIT_MS = 5000;

export type SetupOptions = {
  modelLogin?: ModelLogin;
  toolRunner?: ToolRunner;
  refreshEnvironment?: () => Promise<number>;
  permissions?: () => Promise<PermissionCheck[]>;
};

type SetupHooks = {
  signedIn: (provider: string) => void;
  signedOut: (provider: string) => Promise<void>;
  reloadModels: () => Promise<void>;
  listClaudeModels: () => Promise<void>;
  cliSkills: ReturnType<typeof createCliSkills>;
};

export const createSetup = (
  readSettings: () => Promise<SettingsValues>,
  hooks: SetupHooks,
  options: SetupOptions = {},
) => {
  const { signedIn, signedOut, reloadModels, listClaudeModels, cliSkills } = hooks;
  const bundle = runningBundle();
  const skills = createSkillManager(bundle.skills, cliSkills);

  const tools = memoPromise(
    () => checkTools({ run: options.toolRunner, manifest: bundle.manifest, bundled: bundle.tools }),
    { ttlMs: TOOLS_REUSE_MS },
  );

  const models = options.modelLogin ?? createModelLogin({ signedIn });

  return {
    models: {
      ...models,
      status: async () => {
        await within(listClaudeModels(), CLAUDE_MODELS_WAIT_MS, undefined);

        return models.status();
      },
      signOut: async (provider: string) => {
        await models.signOut(provider);
        await signedOut(provider);
        await reloadModels();
      },
    },
    tools: () => tools(),
    linkTool: async (tool: SetupTool) => {
      try {
        return await linkTool(tool, bundle);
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
      await reloadModels();
    },
  };
};
