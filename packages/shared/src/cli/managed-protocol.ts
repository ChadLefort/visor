import * as z from 'zod/mini';

import { WorkspaceRuntimeSchema } from '../chats/ticket';
import { ManagedPortRangeSchema } from '../network';
import {
  ManagedEndpointSchema,
  ManagedPhoneSchema,
  ManagedServiceSchema,
} from './managed-services';

const absolute = z.string().check(z.startsWith('/'));
const mode = z.optional(WorkspaceRuntimeSchema);
const workspace = z.object({ workspace: absolute });

// POSIX worktrees run on macOS and Linux; reject traversal without a Node dependency.
const insideWorkspace = (path: string) => {
  if (path.startsWith('/') || path.includes('\0')) return false;

  let depth = 0;

  for (const part of path.split('/')) {
    if (part === '..') depth--;
    else if (part && part !== '.') depth++;

    if (depth < 0) return false;
  }

  return true;
};

export const ManagedRequests = {
  provider: z.object({ sourceRepo: absolute }),
  services: z.object({ sourceRepo: absolute }),
  prepare: z.object({
    mode,
    host: z.optional(z.string()),
    sourceRepo: absolute,
    root: absolute,
    name: z.string().check(z.regex(/^(?!\.{1,2}$)[^/\0]+$/)),
    branch: z.string().check(z.regex(/^(?!-)[^\s\0]+$/)),
    setupFiles: z._default(z.array(z.string()), []),
    vm: z.optional(absolute),
    clone: z.optional(z.boolean()),
  }),
  publish: z.extend(workspace, { portRange: ManagedPortRangeSchema }),
  start: z.extend(workspace, {
    mode,
    host: z.optional(z.string()),
    services: z.array(z.string()),
    portRange: z.optional(ManagedPortRangeSchema),
  }),
  restart: z.extend(workspace, {
    services: z.optional(z.array(z.string()).check(z.minLength(1))),
  }),
  doctor: z.object({ sourceRepo: absolute }),
  phone: z.extend(workspace, { service: z.string() }),
  stop: z.extend(workspace, {
    services: z.optional(z.array(z.string()).check(z.minLength(1))),
  }),
  remove: workspace,
  status: workspace,
  exec: z.extend(workspace, {
    argv: z.array(z.string().check(z.refine((value) => !value.includes('\0')))).check(
      z.minLength(1),
      z.refine((argv) => (argv[0]?.length ?? 0) > 0),
    ),
    cwd: z.optional(z.string().check(z.refine(insideWorkspace))),
  }),
};

export type ManagedCommand = keyof typeof ManagedRequests;

export type ManagedRequest<C extends ManagedCommand> = z.infer<(typeof ManagedRequests)[C]>;

const container = z.optional(z.object({ project: z.string() }));

export const ManagedResults = {
  /**
   * The provider visor picked for a repository: its id, and whether it's the generic one that serves
   * any repository no other provider claims.
   */
  provider: z.object({
    id: z.string().check(z.minLength(1), z.maxLength(64)),
    generic: z.boolean(),
  }),
  services: z.array(ManagedServiceSchema),
  prepare: z.object({
    workspace: absolute,
    branch: z.string(),
    baseCommit: z.optional(z.string()),
    created: z.optional(z.boolean()),
    copied: z.optional(z.array(z.string())),
    installed: z.optional(z.string()),
    vm: z.optional(absolute),
  }),
  start: z.object({
    services: z.array(ManagedEndpointSchema),
    container,
    notes: z.optional(z.array(z.string())),
  }),
  publish: z.object({ services: z.array(ManagedEndpointSchema) }),
  restart: z.object({ services: z.array(ManagedEndpointSchema) }),
  status: z.object({
    running: z.boolean(),
    services: z.array(ManagedEndpointSchema),
    container,
    phone: z._default(z.array(ManagedPhoneSchema), []),
  }),
  stop: z.object({ stopped: z.int().check(z.minimum(0)) }),
  remove: z.object({ removed: z.literal(true) }),
  doctor: z.object({ ok: z.boolean(), problems: z.array(z.string()) }),
  phone: ManagedPhoneSchema,
  // Exec streams stdout/stderr and returns a process exit status, not a JSON envelope.
  exec: z.int().check(z.minimum(0), z.maximum(255)),
};

export type ManagedResult<C extends ManagedCommand> = z.infer<(typeof ManagedResults)[C]>;

export const ManagedReplySchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);
