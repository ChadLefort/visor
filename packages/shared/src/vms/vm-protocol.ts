import * as z from 'zod/mini';

const absolute = z.string().check(z.startsWith('/'));

export const VmNetworkSchema = z.enum(['internet', 'allowlist', 'none']);

export type VmNetwork = z.infer<typeof VmNetworkSchema>;

export const VmSchema = z.object({ name: z.string(), folder: absolute, running: z.boolean() });

export type Vm = z.infer<typeof VmSchema>;

export const VmRequests = {
  list: z.object({}),
  create: z.object({ folder: absolute, network: z._default(VmNetworkSchema, 'allowlist') }),
  stop: z.object({ folder: absolute }),
  exec: z.object({
    folder: absolute,
    cwd: absolute,
    argv: z
      .array(z.string().check(z.refine((value) => !value.includes('\0'))))
      .check(z.minLength(1)),
  }),
};

export const VmCreateSchema = z.object({
  name: z.string().check(z.regex(/^[a-z0-9][a-z0-9-]{0,39}$/)),
  network: z._default(VmNetworkSchema, 'allowlist'),
});

export type VmCommand = keyof typeof VmRequests;

export const VmResults = {
  list: z.array(VmSchema),
  create: VmSchema,
  stop: z.object({ stopped: z.boolean() }),
  exec: z.int().check(z.minimum(0), z.maximum(255)),
};
