import * as z from 'zod/mini';

import { ModelOptionSchema, ThinkingLevelSchema } from './types';

const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A Pi model provider's id, like `anthropic` or `github-copilot`. */
export const ProviderIdSchema = z.string().check(z.regex(PROVIDER_ID));

export type ModelLoginProvider = z.infer<typeof ProviderIdSchema>;

/** The ChatGPT sign-in that makes images, offered in Settings rather than with the model logins. */
export const IMAGE_LOGIN = 'codex-images';

/** How setup signs in: the provider's account, or an API key or other credentials. */
export const LoginMethodSchema = z.enum(['oauth', 'api_key']);

export type LoginMethod = z.infer<typeof LoginMethodSchema>;

export const ModelLoginStateSchema = z.object({
  provider: ProviderIdSchema,
  method: LoginMethodSchema,
  status: z.enum(['waiting', 'done', 'failed']),
  /** The page to open to sign in. */
  url: z.optional(z.string()),
  /** A code to enter on the provider's page, like Copilot's on GitHub. */
  code: z.optional(z.object({ userCode: z.string(), verificationUri: z.string() })),
  message: z.optional(z.string()),
  /** What the sign-in is waiting for the owner to type or pick, like an API key. */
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

/** A provider as Visor describes it, and whether it's signed in here. */
export const ModelProviderSchema = z.object({
  id: ProviderIdSchema,
  name: z.string(),
  /** The account sign-in's label, like "Sign in with ChatGPT"; unset when it has none. */
  signIn: z.optional(z.string()),
  /** Whether it takes an API key or other credentials. */
  apiKey: z.boolean(),
  /** Whether the owner signed in or saved a key, not just a key in the environment. */
  configured: z.boolean(),
  /** Whether Visor can sign out of it: a sign-in or key saved in Pi, not Claude Code's own. */
  signOut: z.optional(z.boolean()),
  /** The model new tasks use once its models run, from a sign-in or the environment. */
  defaultModel: z.optional(z.string()),
  /** One plain line the sign-in's card shows under its name, when Visor did something with it. */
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

/** Starting a sign-in: which provider, and how. */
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
  /** Removes the provider's saved sign-in or key from Pi. */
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
  /** What to run in a terminal to install it or sign in. */
  fix: z.optional(z.string()),
  /** The desktop app carries its own copy, which Visor falls back to after the owner's. */
  bundled: z.optional(z.boolean()),
  /** The release offers the app's copy for the owner's terminal, which doesn't have it yet. */
  linkable: z.optional(z.boolean()),
});

export type ToolCheck = z.infer<typeof ToolCheckSchema>;

/** Linking one of the app's CLIs into ~/.local/bin. */
export const ToolLinkInputSchema = z.object({ tool: z.enum(SETUP_TOOLS) });

/** Where a linked CLI went, and the line that puts that folder on the shell's path if it isn't. */
export const LinkedToolSchema = z.object({
  path: z.string(),
  addToPath: z.optional(z.object({ line: z.string(), profile: z.string() })),
});

export type LinkedTool = z.infer<typeof LinkedToolSchema>;

/** The macOS settings panes offered during setup. */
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

/** A skill the app carries, and whether the owner's skills folder has one by that name. */
export const SkillCheckSchema = z.object({
  name: z.string(),
  description: z.string(),
  installed: z.boolean(),
});

export type SkillCheck = z.infer<typeof SkillCheckSchema>;

/** The skills setup recommends, and the folder it installs them into. */
export const SkillChecksSchema = z.object({
  folder: z.string(),
  skills: z.array(SkillCheckSchema),
});

export type SkillChecks = z.infer<typeof SkillChecksSchema>;

/** The skills to copy in, by name. */
export const SkillInstallSchema = z.object({
  names: z.array(z.string().check(z.regex(/^[\w-]{1,64}$/))).check(z.maxLength(100)),
});
