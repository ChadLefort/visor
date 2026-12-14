import * as z from 'zod/mini';

import type { NeedsYouItem } from '../needs-you/needs-you';
import { WebUrlSchema } from '../wire';
import { formatPercent, formatUsage } from './beszel-format';
import {
  DISK_FULL_PERCENT,
  DISK_WARN_PERCENT,
  ServerContainerSchema,
  ServerSeriesSchema,
  ServerSystemSchema,
} from './beszel-system';
import type { BusyContainer, ServerSystem } from './beszel-system';
import { ConnectionSchema } from './connection';

const id = z.string().check(z.minLength(1), z.maxLength(200));
const text = z.string().check(z.maxLength(200));
const amount = z.number().check(z.minimum(0));
const instant = z.string().check(z.maxLength(40));

export const BeszelStatusSchema = z.object({
  connected: z.boolean(),
  systems: z.optional(z.number()),
  error: z.optional(z.string()),
});

export type BeszelStatus = z.infer<typeof BeszelStatusSchema>;

export const BeszelSettingsViewSchema = z.object({
  url: z.optional(z.string()),
  tokenSet: z.boolean(),
  expiresAt: z.optional(instant),
  status: z.optional(BeszelStatusSchema),
  connection: ConnectionSchema,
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

export const BESZEL_POLL_MS = 60_000;

/**
 * The spans the charts cover, each read from Beszel's own records for it: one a minute for the last
 * hour, then 10, 20, 120 and 480 minutes apart.
 */
export const SERVER_RANGES = ['1h', '12h', '24h', '1w', '30d'] as const;

export const ServerRangeSchema = z.enum(SERVER_RANGES);

export type ServerRange = z.infer<typeof ServerRangeSchema>;

export const ServersQuerySchema = z.strictObject({ range: z.optional(ServerRangeSchema) });

// oxlint-disable-next-line visor/comments -- PocketBase record id format
/** PocketBase's record ids, like a system's in Beszel: lowercase letters and digits. */
export const BESZEL_ID = /^[a-z0-9]{1,32}$/;

export const ServerParamSchema = z.object({ id: z.string().check(z.regex(BESZEL_ID)) });

export const OVERVIEW_RANGES = ['1h', '24h', '1w'] as const satisfies readonly ServerRange[];

export const SERVER_RANGE_SPANS: Record<ServerRange, string> = {
  '1h': 'last hour',
  '12h': 'last 12 hours',
  '24h': 'last 24 hours',
  '1w': 'last week',
  '30d': 'last 30 days',
};

export const ServerCardSchema = z.object({
  ...ServerSystemSchema.shape,
  spark: z.array(z.tuple([z.number(), z.number()])).check(z.maxLength(120)),
});

export type ServerCard = z.infer<typeof ServerCardSchema>;

type ServerNotice = { system: string; name: string; text: string };

export const serverNotices = (systems: readonly ServerSystem[]): ServerNotice[] =>
  systems.flatMap((system) => {
    const base = { system: system.id, name: system.name };

    if (system.status === 'down') {
      return [{ ...base, text: `${system.name} is down. Beszel has lost touch with it.` }];
    }

    const disks = [
      ...(system.diskPercent >= DISK_WARN_PERCENT
        ? [
            `${system.name}'s disk is ${formatPercent(system.diskPercent)} full${system.disk ? `: ${formatUsage(system.disk)}` : ''}.`,
          ]
        : []),
      ...(system.disks ?? [])
        .filter((disk) => disk.percent >= DISK_WARN_PERCENT)
        .map(
          (disk) => `${system.name}'s ${disk.name} disk is ${formatPercent(disk.percent)} full.`,
        ),
    ];

    return disks.map((notice) => ({ ...base, text: notice }));
  });

export type ServersOverview = {
  connected: boolean;
  url?: string;
  readAt?: string;
  error?: string;
  range: ServerRange;
  systems: ServerCard[];
  notices: ServerNotice[];
  containers?: BusyContainer[];
};

export const ServerDetailSchema = z.object({
  url: z.string(),
  readAt: instant,
  range: ServerRangeSchema,
  system: ServerSystemSchema,
  series: ServerSeriesSchema,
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
  disk: z.optional(text),
  percent: z.optional(amount),
  since: instant,
});

export type ServerAlert = z.infer<typeof ServerAlertSchema>;

export const serverAlerts = (
  systems: readonly ServerSystem[],
  since: (key: string) => string,
): ServerAlert[] =>
  systems.flatMap((system): ServerAlert[] => {
    const base = { system: system.id, name: system.name };

    if (system.status === 'down') {
      return [{ ...base, kind: 'down', since: since(`${system.id}:down`) }];
    }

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
