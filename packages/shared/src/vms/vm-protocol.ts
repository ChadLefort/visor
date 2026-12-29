import * as z from 'zod/mini';

import { OBJECT_ID } from '../git/commit-ids';
import { ManagedPortRangeSchema } from '../network';

const absolute = z.string().check(z.startsWith('/'));

export const DEVVM_MISSING =
  "devvm isn't installed. Install it from https://devvm.dev to run commands in a VM.";

export const UNREADABLE_VM = "devvm can't read the state of";

export const VmNetworkSchema = z.enum(['internet', 'allowlist', 'none']);

export type VmNetwork = z.infer<typeof VmNetworkSchema>;

export const VmSchema = z.object({
  name: z.string(),
  // oxlint-disable-next-line visor/comments -- devvm lists a VM whose state it can't read without its folder
  folder: z.union([absolute, z.literal('')]),
  running: z.boolean(),
  clone: z.boolean(),
  network: z.string(),
  image: z.string(),
  desktop: z.boolean(),
  missing: z.optional(z.boolean()),
});

export type Vm = z.infer<typeof VmSchema>;

export const VmFolderSchema = z.object({ folder: absolute });

export const VmHostPortSchema = z.object({
  host: z.string().check(z.minLength(1), z.maxLength(253)),
  port: z.int().check(z.minimum(1), z.maximum(65_535)),
});

export type VmHostPort = z.infer<typeof VmHostPortSchema>;

const GitNameSchema = z.string().check(z.minLength(1), z.maxLength(250));

export const VmRequests = {
  list: z.object({
    whole: z._default(z.boolean(), false),
    folders: z._default(z.array(absolute), []),
  }),
  create: z.extend(VmFolderSchema, { clone: z._default(z.boolean(), false) }),
  start: VmFolderSchema,
  stop: VmFolderSchema,
  restart: VmFolderSchema,
  rebuild: z.extend(VmFolderSchema, { confirmed: z._default(z.boolean(), false) }),
  remove: VmFolderSchema,
  fetch: VmFolderSchema,
  ports: z.extend(VmFolderSchema, { portRange: ManagedPortRangeSchema }),
  logins: z.extend(VmFolderSchema, { renews: z._default(z.boolean(), false) }),
  blocked: VmFolderSchema,
  allow: z.extend(VmFolderSchema, VmHostPortSchema.shape),
  send: z.extend(VmFolderSchema, { from: GitNameSchema, branch: GitNameSchema }),
  desktop: VmFolderSchema,
  exec: z.extend(VmFolderSchema, {
    cwd: absolute,
    argv: z
      .array(z.string().check(z.refine((value) => !value.includes('\0'))))
      .check(z.minLength(1)),
    detached: z._default(z.boolean(), false),
  }),
};

export const VmDesktopSchema = z.object({
  host: z.literal('127.0.0.1'),
  port: z.int().check(z.minimum(1), z.maximum(65_535)),
  password: z.string(),
});

export type VmDesktop = z.infer<typeof VmDesktopSchema>;

export const NEW_VM = 'new';

export const VmSetupStepSchema = z.enum([
  'making',
  'packages',
  'services',
  'data',
  'getting',
  'installing',
  'starting',
]);

export type VmSetupStep = z.infer<typeof VmSetupStepSchema>;

export const VmStateSchema = z.enum([...VmSetupStepSchema.options, 'stopped']);

export type VmState = z.infer<typeof VmStateSchema>;

export const VmSetupLineSchema = z.object({ step: VmSetupStepSchema });

export const VmBroughtBackSchema = z.object({
  message: z.string(),
  detail: z.optional(z.string()),
});

export type VmBroughtBack = z.infer<typeof VmBroughtBackSchema>;

export const VM_ACTIONS = ['start', 'stop', 'restart', 'rebuild', 'remove', 'fetch'] as const;

export type VmAction = (typeof VM_ACTIONS)[number];

// oxlint-disable-next-line visor/comments -- what devvm update and devvm rm do
// Rebuilding can build images first, and removing starts a stopped VM to save its agents' history.
export const VM_ACTION_LIMITS_MS = { rebuild: 40 * 60_000, remove: 15 * 60_000 } as const;

export type VmCommand = keyof typeof VmRequests;

type VmRequestTypes = { [C in VmCommand]: z.infer<(typeof VmRequests)[C]> };

export type VmRequest<C extends VmCommand> = VmRequestTypes[C];

export const VmResults = {
  list: z.array(VmSchema),
  create: VmSchema,
  start: VmSchema,
  stop: z.object({ stopped: z.boolean() }),
  restart: VmSchema,
  rebuild: VmSchema,
  remove: z.object({ removed: z.literal(true) }),
  fetch: z.object({
    repos: z.array(
      z.object({
        path: z.string(),
        remote: z.string(),
        branches: z.array(z.string()),
        saved: z.optional(z.array(z.string())),
      }),
    ),
    branches: z.array(z.object({ name: z.string(), repos: z.array(z.string()) })),
  }),
  ports: z.object({ opened: z.literal(true) }),
  logins: z.object({ given: z.literal(true) }),
  blocked: z.object({
    hosts: z.array(z.extend(VmHostPortSchema, { count: z.number(), lastAt: z.string() })),
  }),
  allow: z.object({ allowed: z.literal(true) }),
  send: z.object({ commit: z.string().check(z.regex(OBJECT_ID)) }),
  desktop: VmDesktopSchema,
  exec: z.int().check(z.minimum(0), z.maximum(255)),
};

export type VmResult<C extends VmCommand> = z.infer<(typeof VmResults)[C]>;
