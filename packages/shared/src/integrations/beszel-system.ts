import * as z from 'zod/mini';

// One Beszel system's readings, as the Servers page and the frame's server cards read them. Kept
// apart from the connector's settings, so a frame's server cards load no more than these.

export const DISK_WARN_PERCENT = 80;

export const DISK_FULL_PERCENT = 90;

export const TEMP_WARN_C = 70;
export const TEMP_HOT_C = 85;
export const TEMP_GROUP_THRESHOLD = 6;

export const ServerStatusSchema = z.enum(['up', 'down', 'paused', 'pending']);

export const CONTAINER_HEALTHS = ['none', 'starting', 'healthy', 'unhealthy'] as const;

export const ContainerHealthSchema = z.enum(CONTAINER_HEALTHS);

export type ContainerHealth = z.infer<typeof ContainerHealthSchema>;

export const SERVER_TEXT_MAX = 200;

const id = z.string().check(z.minLength(1), z.maxLength(SERVER_TEXT_MAX));
const text = z.string().check(z.maxLength(SERVER_TEXT_MAX));
const amount = z.number().check(z.minimum(0));
const instant = z.string().check(z.maxLength(40));

export const ServerUsageSchema = z.object({ used: amount, total: amount });

export type ServerUsage = z.infer<typeof ServerUsageSchema>;

export const ServerRateSchema = z.object({ recv: amount, sent: amount });

export const ServerDiskSchema = z.object({
  name: text,
  percent: amount,
  used: z.optional(amount),
  total: z.optional(amount),
  read: z.optional(amount),
  write: z.optional(amount),
});

export const ServerTemperatureSchema = z.object({
  name: text,
  celsius: z.number(),
});

export type ServerTemperature = z.infer<typeof ServerTemperatureSchema>;

const ThermalSummarySchema = z.object({
  zones: z.array(
    z.object({
      name: text,
      peak: z.number(),
      min: z.number(),
      count: z.int(),
      detail: z.optional(text),
    }),
  ),
  grouped: z.boolean(),
  total: z.int(),
});

export type ThermalSummary = z.infer<typeof ThermalSummarySchema>;

export const ServerGpuSchema = z.object({
  id: text,
  name: text,
  usage: amount,
  memory: z.optional(ServerUsageSchema),
  power: z.optional(amount),
});

/** One system as Beszel last reported it. Percentages run 0 to 100. */
export const ServerSystemSchema = z.object({
  id,
  name: text,
  status: ServerStatusSchema,
  uptime: z.optional(amount),
  cpu: amount,
  load: z.optional(z.tuple([amount, amount, amount])),
  cores: z.optional(z.int()),
  memoryPercent: amount,
  memory: z.optional(ServerUsageSchema),
  memoryCache: z.optional(amount),
  swap: z.optional(ServerUsageSchema),
  diskPercent: amount,
  disk: z.optional(ServerUsageSchema),
  disks: z.optional(z.array(ServerDiskSchema).check(z.maxLength(16))),
  network: z.optional(ServerRateSchema),
  /** Degrees Celsius, the sensor Beszel shows on its dashboard. */
  temperature: z.optional(z.number()),
  temperatures: z.optional(z.array(ServerTemperatureSchema).check(z.maxLength(32))),
  thermal: z.optional(ThermalSummarySchema),
  gpus: z.optional(z.array(ServerGpuSchema).check(z.maxLength(8))),
  containers: z.optional(z.int()),
  unhealthyContainers: z.optional(z.int()),
  updatableContainers: z.optional(z.int()),
  podman: z.optional(z.boolean()),
  services: z.optional(z.object({ total: z.int(), failed: z.int() })),
  updates: z.optional(z.object({ total: z.int(), security: z.optional(z.int()) })),
  hostname: z.optional(text),
  kernel: z.optional(text),
  arch: z.optional(text),
  os: z.optional(text),
  cpuModel: z.optional(text),
  agent: z.optional(text),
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
  temperature: z.optional(values),
  gpu: z.optional(values),
  load: z.optional(values),
});

export type ServerSeries = z.infer<typeof ServerSeriesSchema>;

/** A container's latest reading: CPU percent, memory in bytes and network in bytes a second. */
export const ServerContainerSchema = z.object({
  id: z.optional(id),
  name: text,
  image: z.optional(text),
  status: z.optional(text),
  health: z.optional(ContainerHealthSchema),
  ports: z.optional(text),
  updatable: z.optional(z.boolean()),
  updatedAt: z.optional(instant),
  cpu: amount,
  memory: amount,
  recv: amount,
  sent: amount,
});

export type ServerContainer = z.infer<typeof ServerContainerSchema>;

export const BUSY_CONTAINERS = 8;

export const BusyContainerSchema = z.object({
  ...ServerContainerSchema.shape,
  system: text,
  systemId: z.optional(id),
});

export type BusyContainer = z.infer<typeof BusyContainerSchema>;

export const FleetContainerSchema = z.object({
  ...ServerContainerSchema.shape,
  systemId: id,
  system: text,
});

export type FleetContainer = z.infer<typeof FleetContainerSchema>;

export const ContainerSeriesSchema = z.object({
  at: values,
  cpu: values,
  memory: values,
  recv: values,
  sent: values,
});

export type ContainerSeries = z.infer<typeof ContainerSeriesSchema>;

export const ContainerHistorySchema = z.object({
  at: values,
  items: z
    .array(
      z.object({
        name: text,
        cpu: values,
        memory: values,
      }),
    )
    .check(z.maxLength(8)),
});

export type ContainerHistory = z.infer<typeof ContainerHistorySchema>;
