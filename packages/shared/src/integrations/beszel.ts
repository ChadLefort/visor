import * as z from 'zod/mini';

import type { NeedsYouItem } from '../needs-you';
import { WebUrlSchema } from '../wire';
import {
  BUSY_CONTAINERS,
  BusyContainerSchema,
  DISK_FULL_PERCENT,
  ServerContainerSchema,
  ServerSeriesSchema,
  type ServerSystem,
  ServerSystemSchema,
} from './beszel-system';

const id = z.string().check(z.minLength(1), z.maxLength(200));
const text = z.string().check(z.maxLength(200));
const amount = z.number().check(z.minimum(0));
const instant = z.string().check(z.maxLength(40));

/** Whether Beszel took the saved token, and how many systems it can see with it. */
export const BeszelStatusSchema = z.object({
  connected: z.boolean(),
  systems: z.optional(z.number()),
  error: z.optional(z.string()),
});

export type BeszelStatus = z.infer<typeof BeszelStatusSchema>;

/**
 * Beszel as Connectors shows it: the hub, whether a token is saved, never it, and when it stops
 * working, since Beszel's tokens can't be renewed.
 */
export const BeszelSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  tokenSet: z.boolean(),
  expiresAt: z.optional(instant),
  status: z.optional(BeszelStatusSchema),
});

export type BeszelSettingsView = z.infer<typeof BeszelSettingsViewSchema>;

/**
 * What Connectors saves: the hub and an API token, one PocketBase makes for a Beszel user with
 * Impersonate. Leaving the token out keeps the saved one for the same hub; `remove` disconnects.
 */
export const BeszelUpdateSchema = z.union([
  z.strictObject({ remove: z.literal(true) }),
  z.strictObject({
    url: WebUrlSchema,
    token: z.optional(
      z.string().check(z.trim(), z.minLength(1), z.maxLength(4096), z.regex(/^\S+$/)),
    ),
  }),
]);

export type BeszelUpdate = z.infer<typeof BeszelUpdateSchema>;

/** How often Visor reads Beszel's systems, stats and containers. */
export const BESZEL_POLL_MS = 60_000;

/**
 * The spans the charts cover, each read from Beszel's own records for it: one a minute for the last
 * hour, then 10, 20, 120 and 480 minutes apart.
 */
export const SERVER_RANGES = ['1h', '12h', '24h', '1w', '30d'] as const;

export const ServerRangeSchema = z.enum(SERVER_RANGES);

export type ServerRange = z.infer<typeof ServerRangeSchema>;

/** `?range=` on the overview and a server's page; one hour when left out. */
export const ServersQuerySchema = z.strictObject({ range: z.optional(ServerRangeSchema) });

/** A system's id in Beszel, which PocketBase makes of lowercase letters and digits. */
export const ServerParamSchema = z.object({ id: z.string().check(z.regex(/^[a-z0-9]{1,32}$/)) });

/** The overview's spans; a server's own page offers them all. */
export const OVERVIEW_RANGES = ['1h', '24h', '1w'] as const satisfies readonly ServerRange[];

/** A card on the overview: the system with its CPU over the range, as `[epochMs, percent]`. */
export const ServerCardSchema = z.object({
  ...ServerSystemSchema.shape,
  spark: z.array(z.tuple([z.number(), z.number()])).check(z.maxLength(120)),
});

export type ServerCard = z.infer<typeof ServerCardSchema>;

/** Every system Beszel reports, or why there are none. */
export const ServersOverviewSchema = z.object({
  connected: z.boolean(),
  /** The hub, for Open Beszel. */
  url: z.optional(z.string()),
  /** When Visor last read Beszel. */
  readAt: z.optional(instant),
  error: z.optional(z.string()),
  range: ServerRangeSchema,
  systems: z.array(ServerCardSchema).check(z.maxLength(100)),
  /** The busiest containers across every system, busiest first, once Beszel has been read. */
  containers: z.optional(z.array(BusyContainerSchema).check(z.maxLength(BUSY_CONTAINERS))),
});

export type ServersOverview = z.infer<typeof ServersOverviewSchema>;

/** One system's page: its readings now, its charts over the range and its containers. */
export const ServerDetailSchema = z.object({
  url: z.string(),
  readAt: instant,
  range: ServerRangeSchema,
  system: ServerSystemSchema,
  series: ServerSeriesSchema,
  /** Busiest first. */
  containers: z.array(ServerContainerSchema).check(z.maxLength(500)),
});

export type ServerDetail = z.infer<typeof ServerDetailSchema>;

/**
 * A system that's down or a disk past `DISK_FULL_PERCENT`, for Needs you. `since` is when Visor first
 * saw it, so a dismissal holds until it clears and happens again.
 */
export const ServerAlertSchema = z.object({
  system: id,
  name: text,
  kind: z.enum(['down', 'disk']),
  /** The full filesystem's name; the root disk has none. */
  disk: z.optional(text),
  percent: z.optional(amount),
  since: instant,
});

export type ServerAlert = z.infer<typeof ServerAlertSchema>;

/** The systems that are down and the disks that are full. */
export const serverAlerts = (
  systems: readonly ServerSystem[],
  since: (key: string) => string,
): ServerAlert[] =>
  systems.flatMap((system): ServerAlert[] => {
    const base = { system: system.id, name: system.name };

    if (system.status === 'down')
      return [{ ...base, kind: 'down', since: since(`${system.id}:down`) }];

    const disks: { disk?: string; percent: number }[] = [
      { percent: system.diskPercent },
      ...(system.disks ?? []).map((disk) => ({ disk: disk.name, percent: disk.percent })),
    ];

    return disks.flatMap((disk) =>
      disk.percent >= DISK_FULL_PERCENT
        ? [{ ...base, kind: 'disk', ...disk, since: since(`${system.id}:disk:${disk.disk ?? ''}`) }]
        : [],
    );
  });

const diskName = (alert: ServerAlert) =>
  alert.disk ? `${alert.name}'s ${alert.disk} disk` : `${alert.name}'s disk`;

/** Needs you's rows for the alerts. */
export const serverNeeds = (alerts: readonly ServerAlert[] | undefined): NeedsYouItem[] =>
  (alerts ?? []).map((alert) => ({
    id: `server:${alert.system}:${alert.kind}${alert.disk ? `:${alert.disk}` : ''}`,
    kind: 'server',
    state: 'server',
    label: alert.name,
    title: alert.kind === 'down' ? `${alert.name} is down` : `${diskName(alert)} is full`,
    action: alert.kind === 'down' ? 'Check the server' : 'Free up space',
    reason:
      alert.kind === 'down'
        ? 'Beszel lost touch with it'
        : `${Math.round(alert.percent ?? 0)}% full`,
    target: { kind: 'server', id: alert.system },
    pulls: [],
    version: `${alert.kind}@${alert.since}`,
  }));
