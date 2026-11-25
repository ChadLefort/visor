import * as z from 'zod/mini';

// Exact hosts only: aliases, wildcards and other 127/8 addresses do not establish local trust.
export const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

export const isLoopbackHost = (host: string) => LOOPBACK_HOSTS.includes(host);

/** Whether a connection's transport address is this machine's own, IPv4-mapped IPv6 included. */
export const isLoopbackAddress = (address: string) =>
  isLoopbackHost(address) || address === '::ffff:127.0.0.1';

export const MIN_PORT = 1;
export const MAX_PORT = 65535;
export const MIN_MANAGED_PORT = 1024;
export const MAX_MANAGED_PORTS = 1000;

export const PortSchema = z.int().check(z.gte(MIN_PORT), z.lte(MAX_PORT));
export const ManagedPortSchema = PortSchema.check(z.gte(MIN_MANAGED_PORT));

export const PortRangeSchema = z
  .object({ min: PortSchema, max: PortSchema })
  .check(z.refine(({ min, max }) => min <= max));

export type PortRange = z.infer<typeof PortRangeSchema>;

export const ManagedPortRangeSchema = z
  .object({ min: ManagedPortSchema, max: ManagedPortSchema })
  .check(z.refine(({ min, max }) => min <= max));

export const SettingsPortRangeSchema = z
  .strictObject({ min: ManagedPortSchema, max: ManagedPortSchema })
  .check(z.refine(({ min, max }) => min <= max && max - min < MAX_MANAGED_PORTS));

export const parsePortRange = (range: string): PortRange | null => {
  const match = /^(\d+)-(\d+)$/.exec(range);

  if (!match) return null;

  const parsed = PortRangeSchema.safeParse({ min: Number(match[1]), max: Number(match[2]) });

  return parsed.success ? parsed.data : null;
};
