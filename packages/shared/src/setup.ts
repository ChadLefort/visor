import * as z from 'zod/mini';

import { ModelOptionSchema, ThinkingLevelSchema } from './types';

const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const ProviderIdSchema = z.string().check(z.regex(PROVIDER_ID));

export type ModelLoginProvider = z.infer<typeof ProviderIdSchema>;

/** The ChatGPT sign-in that makes images, offered in Settings rather than with the model logins. */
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
  /** Whether the owner signed in or saved a key, not just a key in the environment. */
  configured: z.boolean(),
  /** Whether Visor can sign out of it: a sign-in or key saved in Pi, not Claude Code's own. */
  signOut: z.optional(z.boolean()),
  /** The model new tasks use once its models run, from a sign-in or the environment. */
  defaultModel: z.optional(z.string()),
  note: z.optional(z.string()),
});

export type ModelProvider = z.infer<typeof ModelProviderSchema>;

/** `models` are the signed-in providers' models, read fresh, for picking the default during setup. */
export const ModelLoginStatusSchema = z.object({
  providers: z.array(ModelProviderSchema),
  models: z.array(ModelOptionSchema),
  /** The default model Pi's own settings name, while its provider is signed in and still has it. */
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

const providerError = 'Choose a model provider.';

export const ModelLoginStartSchema = z.object({
  provider: z
    .string({ error: providerError })
    .check(z.regex(PROVIDER_ID, { error: providerError })),
  method: z.enum(['oauth', 'api_key'], { error: 'Sign in, or use an API key.' }),
});

export const ModelLoginLogoutSchema = z.object({ provider: ProviderIdSchema });

/** What the owner typed or picked; blank is an answer too. */
export const ModelLoginAnswerSchema = z.object({ value: z.string().check(z.maxLength(4096)) });

export type ModelLogin = {
  status: () => Promise<ModelLoginStatus>;
  start: (provider: ModelLoginProvider, method: LoginMethod) => Promise<ModelLoginState>;
  answer: (value: string) => void;
  cancel: () => void;
  signOut: (provider: ModelLoginProvider) => Promise<void>;
};

// visor is Visor's own; setup lists it only where a release offers it for the terminal.
export const SETUP_TOOLS = ['git', 'gh', 'jira', 'visor'] as const;

export type SetupTool = (typeof SETUP_TOOLS)[number];

export const ToolCheckSchema = z.object({
  tool: z.enum(SETUP_TOOLS),
  installed: z.boolean(),
  /** Unset for tools without a sign-in. */
  signedIn: z.optional(z.boolean()),
  version: z.optional(z.string()),
  fix: z.optional(z.string()),
  /** The desktop app carries its own copy, which Visor falls back to after the owner's. */
  bundled: z.optional(z.boolean()),
  /** The release offers the app's copy for the owner's terminal, which doesn't have it yet. */
  linkable: z.optional(z.boolean()),
});

export type ToolCheck = z.infer<typeof ToolCheckSchema>;

export const ToolLinkInputSchema = z.object({ tool: z.enum(SETUP_TOOLS) });

export const LinkedToolSchema = z.object({
  path: z.string(),
  addToPath: z.optional(z.object({ line: z.string(), profile: z.string() })),
});

export type LinkedTool = z.infer<typeof LinkedToolSchema>;

export const MAC_PERMISSIONS = [
  'notifications',
  'app-management',
  'local-network',
  'full-disk',
  'accessibility',
] as const;

export type MacPermission = (typeof MAC_PERMISSIONS)[number];

/** `granted` is unset where macOS gives no way to tell. */
export const PermissionCheckSchema = z.object({
  permission: z.enum(MAC_PERMISSIONS),
  granted: z.optional(z.boolean()),
});

export type PermissionCheck = z.infer<typeof PermissionCheckSchema>;

export const SkillCheckSchema = z.object({
  name: z.string(),
  description: z.string(),
  installed: z.boolean(),
});

export type SkillCheck = z.infer<typeof SkillCheckSchema>;

export const SkillChecksSchema = z.object({
  folder: z.string(),
  skills: z.array(SkillCheckSchema),
});

export type SkillChecks = z.infer<typeof SkillChecksSchema>;

export const SkillInstallSchema = z.object({
  names: z.array(z.string().check(z.regex(/^[\w-]{1,64}$/))).check(z.maxLength(100)),
});
