import * as z from 'zod/mini';

import { ModelOptionSchema, ThinkingLevelSchema } from '../models/model-options';
import { ProviderIdSchema } from '../models/model-preferences';
import {
  ManagedSkillStatusSchema,
  SKILL_NAME_PATTERN,
  SkillOriginSchema,
} from '../skills/managed-skills';

export type ModelLoginProvider = z.infer<typeof ProviderIdSchema>;

export const IMAGE_LOGIN = 'codex-images';

export const LoginMethodSchema = z.enum(['oauth', 'api_key']);

export type LoginMethod = z.infer<typeof LoginMethodSchema>;

export const ModelLoginStateSchema = z.object({
  provider: ProviderIdSchema,
  method: LoginMethodSchema,
  status: z.enum(['waiting', 'done', 'failed']),
  url: z.optional(z.string()),
  code: z.optional(z.object({ userCode: z.string(), verificationUri: z.string() })),
  message: z.optional(z.string()),
  prompt: z.optional(
    z.union([
      z.object({
        type: z.enum(['text', 'secret', 'manual_code']),
        message: z.string(),
        placeholder: z.optional(z.string()),
      }),
      z.object({
        type: z.literal('select'),
        message: z.string(),
        options: z.array(
          z.object({ id: z.string(), label: z.string(), description: z.optional(z.string()) }),
        ),
      }),
    ]),
  ),
  error: z.optional(z.string()),
});

export type ModelLoginState = z.infer<typeof ModelLoginStateSchema>;

export const ModelProviderSchema = z.object({
  id: ProviderIdSchema,
  name: z.string(),
  signIn: z.optional(z.string()),
  apiKey: z.boolean(),
  configured: z.boolean(),
  signOut: z.optional(z.boolean()),
  defaultModel: z.optional(z.string()),
});

export type ModelProvider = z.infer<typeof ModelProviderSchema>;

export const ModelLoginStatusSchema = z.object({
  providers: z.array(ModelProviderSchema),
  models: z.array(ModelOptionSchema),
  piDefault: z.optional(
    z.object({
      provider: ProviderIdSchema,
      model: z.string(),
      thinkingLevel: z.optional(ThinkingLevelSchema),
    }),
  ),
  login: z.optional(ModelLoginStateSchema),
});

export type ModelLoginStatus = z.infer<typeof ModelLoginStatusSchema>;

export const MODEL_LOGIN_POLL_MS = 1500;

const providerError = 'Choose a model provider.';

export const ModelLoginStartSchema = z.object({
  provider: z
    .string({ error: providerError })
    .check(
      z.refine((value) => z.safeParse(ProviderIdSchema, value).success, { error: providerError }),
    ),
  method: z.enum(['oauth', 'api_key'], { error: 'Sign in, or use an API key.' }),
});

export const ModelLoginLogoutSchema = z.object({ provider: ProviderIdSchema });

export const ModelLoginAnswerSchema = z.object({ value: z.string().check(z.maxLength(4096)) });

export type ModelLogin = {
  status: () => Promise<ModelLoginStatus>;
  start: (provider: ModelLoginProvider, method: LoginMethod) => Promise<ModelLoginState>;
  answer: (value: string) => void;
  cancel: () => void;
  signOut: (provider: ModelLoginProvider) => Promise<void>;
};

export const SETUP_TOOLS = ['git', 'gh', 'jira', 'visor'] as const;

export type SetupTool = (typeof SETUP_TOOLS)[number];

export const ToolCheckSchema = z.object({
  tool: z.enum(SETUP_TOOLS),
  installed: z.boolean(),
  signedIn: z.optional(z.boolean()),
  version: z.optional(z.string()),
  fix: z.optional(z.string()),
  note: z.optional(z.string()),
  bundled: z.optional(z.boolean()),
  linkable: z.optional(z.boolean()),
});

export type ToolCheck = z.infer<typeof ToolCheckSchema>;

export const ToolLinkInputSchema = z.object({ tool: z.enum(SETUP_TOOLS) });

export const LinkedToolSchema = z.object({
  path: z.string(),
  addToPath: z.optional(z.object({ line: z.string(), profile: z.string() })),
  skill: z.string(),
});

export type LinkedTool = z.infer<typeof LinkedToolSchema>;

export const MAC_PERMISSIONS = [
  'notifications',
  'app-management',
  'local-network',
  'full-disk',
  'accessibility',
  'screen-recording',
] as const;

export type MacPermission = (typeof MAC_PERMISSIONS)[number];

/** `granted` is unset where macOS gives no way to tell. */
export const PermissionCheckSchema = z.object({
  permission: z.enum(MAC_PERMISSIONS),
  granted: z.optional(z.boolean()),
});

export type PermissionCheck = z.infer<typeof PermissionCheckSchema>;

type MacPermissionInfo = {
  name: string;
  list: string;
  purpose: string;
  pane: string;
  addByHand: boolean;
};

export const MAC_PERMISSION_INFO: Record<MacPermission, MacPermissionInfo> = {
  notifications: {
    name: 'Notifications',
    list: 'Notifications',
    purpose: 'Tells you when work needs you.',
    pane: 'x-apple.systempreferences:com.apple.Notifications-Settings.extension',
    addByHand: false,
  },
  'app-management': {
    name: 'App Management',
    list: 'App Management',
    purpose: 'Lets agents update other apps.',
    pane: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles',
    addByHand: true,
  },
  'local-network': {
    name: 'Local Network',
    list: 'Local Network',
    purpose: 'Reaches your linked Visors and devices at home.',
    pane: 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork',
    addByHand: false,
  },
  'full-disk': {
    name: 'Full Disk Access',
    list: 'Full Disk Access',
    purpose: 'Lets agents open files macOS protects, like Mail.',
    pane: 'x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles',
    addByHand: true,
  },
  accessibility: {
    name: 'Accessibility',
    list: 'Accessibility',
    purpose: 'Lets agents see, click and type in other apps.',
    pane: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    addByHand: true,
  },
  'screen-recording': {
    name: 'Screen Recording',
    list: 'Screen & System Audio Recording',
    purpose: 'Lets agents take pictures of other apps. Visor never records video.',
    pane: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
    addByHand: true,
  },
};

export const SkillCheckSchema = z.object({
  name: z.string(),
  description: z.string(),
  installed: z.boolean(),
  status: z.optional(ManagedSkillStatusSchema),
  origin: z.optional(SkillOriginSchema),
  cliName: z.optional(z.string()),
  linkTarget: z.optional(z.string()),
  error: z.optional(z.string()),
});

export type SkillCheck = z.infer<typeof SkillCheckSchema>;

export const SkillChecksSchema = z.object({
  folder: z.string(),
  skills: z.array(SkillCheckSchema),
});

export type SkillChecks = z.infer<typeof SkillChecksSchema>;

export const SkillInstallSchema = z.object({
  names: z.array(z.string().check(z.regex(SKILL_NAME_PATTERN))).check(z.maxLength(100)),
  force: z.optional(z.boolean()),
});
