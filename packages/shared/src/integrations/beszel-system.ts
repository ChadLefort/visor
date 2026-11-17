import * as z from 'zod/mini';

// One Beszel system's readings, as the Servers page and the frame's server cards read them. Kept
// apart from the connector's settings, so a frame's server cards load no more than these.

/** A disk this full turns its meter yellow and shows on the Servers page. */
export const DISK_WARN_PERCENT = 80;

/** A disk this full lands in Needs you. */
export const DISK_FULL_PERCENT = 90;

export const ServerStatusSchema = z.enum(['up', 'down', 'paused', 'pending']);

export type ServerStatus = z.infer<typeof ServerStatusSchema>;

/** The longest id, name or other text a reading carries; the server cuts what's longer. */
export const SERVER_TEXT_MAX = 200;

const id = z.string().check(z.minLength(1), z.maxLength(SERVER_TEXT_MAX));
const text = z.string().check(z.maxLength(SERVER_TEXT_MAX));
const amount = z.number().check(z.minimum(0));
const instant = z.string().check(z.maxLength(40));

/** Bytes in use out of the total. */
export const ServerUsageSchema = z.object({ used: amount, total: amount });

export type ServerUsage = z.infer<typeof ServerUsageSchema>;

/** Bytes a second each way. */
export const ServerRateSchema = z.object({ recv: amount, sent: amount });

/** One system as Beszel last reported it. Percentages run 0 to 100. */
export const ServerSystemSchema = z.object({
  id,
  name: text,
  status: ServerStatusSchema,
  /** Seconds since it booted. */
  uptime: z.optional(amount),
  cpu: amount,
  /** The 1, 5 and 15 minute load averages. */
  load: z.optional(z.tuple([amount, amount, amount])),
  cores: z.optional(z.int()),
  memoryPercent: amount,
  memory: z.optional(ServerUsageSchema),
  swap: z.optional(ServerUsageSchema),
  diskPercent: amount,
  disk: z.optional(ServerUsageSchema),
  /** Other filesystems the agent watches, by name, and how full each is. */
  disks: z.optional(z.array(z.object({ name: text, percent: amount })).check(z.maxLength(16))),
  network: z.optional(ServerRateSchema),
  /** Degrees Celsius, the sensor Beszel shows on its dashboard. */
  temperature: z.optional(z.number()),
  containers: z.optional(z.int()),
  os: z.optional(text),
  cpuModel: z.optional(text),
  agent: z.optional(text),
  /** When Beszel last heard from it. */
  updatedAt: instant,
});

export type ServerSystem = z.infer<typeof ServerSystemSchema>;

const values = z.array(z.number()).check(z.maxLength(120));

/**
 * A system's readings over a range, oldest first, one entry per record in every list: `at` in epoch
 * milliseconds, CPU in percent, memory in bytes used, the rest in bytes a second.
 */
export const ServerSeriesSchema = z.object({
  at: values,
  cpu: values,
  memory: values,
  recv: values,
  sent: values,
  read: values,
  write: values,
});

export type ServerSeries = z.infer<typeof ServerSeriesSchema>;

/** A container's latest reading: CPU percent, memory in bytes and network in bytes a second. */
export const ServerContainerSchema = z.object({
  name: text,
  cpu: amount,
  memory: amount,
  recv: amount,
  sent: amount,
});

export type ServerContainer = z.infer<typeof ServerContainerSchema>;

/** How many of the busiest containers, across every system, the frame and Home are sent. */
export const BUSY_CONTAINERS = 8;

/** One of the busiest containers across every system, with its system's name. */
export const BusyContainerSchema = z.object({
  ...ServerContainerSchema.shape,
  system: text,
});

export type BusyContainer = z.infer<typeof BusyContainerSchema>;
