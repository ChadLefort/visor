import type { SettingsValues } from '@visor/shared/settings/settings';
import type {
  ModelLogin,
  PermissionCheck,
  SetupTool,
  SkillChecks,
} from '@visor/shared/setup/setup';

import { memoPromise, within } from '~/server/cache/promises';
import { refreshBackendEnvironment } from '~/server/local-backend/launch';
import { runningBundle } from '~/server/runtime/app-bundle';

import { addCliSkill } from './cli-skill';
import { createModelLogin } from './model-login';
import { checkPermissions } from './permissions';
import { createSkillManager } from './skills';
import type { createCliSkills } from './skills';
import { checkTools, linkTool } from './tool-check';
import type { ToolRunner } from './tool-check';

const TOOLS_REUSE_MS = 3000;
const CLAUDE_MODELS_WAIT_MS = 5000;

const OFFERED_SKILLS = new Set(['pr-description', 'pr-babysit', 'merge-conflict']);

const offered = ({ folder, skills }: SkillChecks): SkillChecks => ({
  folder,
  skills: skills.filter(({ name }) => OFFERED_SKILLS.has(name)),
});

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

  const skillsRoot = async () => (await readSettings()).skillsRoot;
  const bundledSkills = async () => skills.check(await skillsRoot());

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
        const linked = await linkTool(tool, bundle);

        return { ...linked, skill: await addCliSkill(skills, skillsRoot) };
      } finally {
        tools.clear();
      }
    },
    bundledSkills,
    offeredSkills: async () => offered(await bundledSkills()),
    permissions: () => (options.permissions ?? checkPermissions)(),
    installSkills: async (names: string[], force?: boolean) =>
      offered(await skills.install(await skillsRoot(), names, force)),
    removeSkills: async (names: string[], force?: boolean) =>
      offered(await skills.remove(await skillsRoot(), names, force)),
    refresh: async () => {
      await (options.refreshEnvironment ?? refreshBackendEnvironment)();
      tools.clear();
      await reloadModels();
    },
  };
};
