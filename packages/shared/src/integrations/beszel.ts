import * as z from 'zod/mini';

import type { NeedsYouItem } from '../needs-you/needs-you';
import { WebUrlSchema } from '../wire';
import { formatPercent, formatUsage } from './beszel-format';
import {
  ContainerHistorySchema,
  ContainerSeriesSchema,
  DISK_FULL_PERCENT,
  DISK_WARN_PERCENT,
  FleetContainerSchema,
  ServerContainerSchema,
  ServerSeriesSchema,
  ServerStatusSchema,
  ServerSystemSchema,
} from './beszel-system';
import type { BusyContainer, ServerContainer, ServerSystem } from './beszel-system';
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
  facts: z.array(z.string()),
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

export const BESZEL_CONTAINER_ID = /^[a-fA-F0-9]{12,64}$/;

export const ServerParamSchema = z.object({ id: z.string().check(z.regex(BESZEL_ID)) });

export const ServerContainerRefParamSchema = z.object({
  id: z.string().check(z.regex(BESZEL_ID)),
  containerId: z.string().check(z.minLength(1), z.maxLength(200)),
});

export const ServerContainerIdParamSchema = z.object({
  id: z.string().check(z.regex(BESZEL_ID)),
  containerId: z.string().check(z.regex(BESZEL_CONTAINER_ID)),
});

export const OVERVIEW_RANGES = ['1h', '24h', '1w'] as const satisfies readonly ServerRange[];

export const SERVER_RANGE_LABELS: Record<ServerRange, string> = {
  '1h': '1 hour',
  '12h': '12 hours',
  '24h': '24 hours',
  '1w': '1 week',
  '30d': '30 days',
};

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

export const serverNotices = (
  systems: readonly ServerSystem[],
  containersBySystem?: ReadonlyMap<string, readonly ServerContainer[]>,
): ServerNotice[] =>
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
          (disk) =>
            `${system.name}'s ${disk.name} disk is ${formatPercent(disk.percent)} full${disk.used !== undefined && disk.total ? `: ${formatUsage({ used: disk.used, total: disk.total })}` : ''}.`,
        ),
    ];

    const unhealthy = (containersBySystem?.get(system.id) ?? [])
      .filter((container) => container.health === 'unhealthy')
      .map((container) => `${system.name}'s ${container.name} container is unhealthy.`);

    return [...disks, ...unhealthy].map((notice) => ({ ...base, text: notice }));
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

const ContainerSystemRefSchema = z.object({
  id,
  name: text,
  status: ServerStatusSchema,
  podman: z.optional(z.boolean()),
});

export const ContainersOverviewSchema = z.object({
  connected: z.boolean(),
  url: z.optional(z.string()),
  readAt: z.optional(instant),
  error: z.optional(z.string()),
  systems: z.array(ContainerSystemRefSchema).check(z.maxLength(200)),
  containers: z.array(FleetContainerSchema).check(z.maxLength(2000)),
});

export type ContainersOverview = z.infer<typeof ContainersOverviewSchema>;

export const ServerDetailSchema = z.object({
  url: z.string(),
  readAt: instant,
  range: ServerRangeSchema,
  system: ServerSystemSchema,
  series: ServerSeriesSchema,
  containers: z.array(ServerContainerSchema).check(z.maxLength(500)),
  containerSeries: z.optional(ContainerHistorySchema),
});

export type ServerDetail = z.infer<typeof ServerDetailSchema>;

export const ContainerDetailSchema = z.object({
  url: z.string(),
  readAt: instant,
  range: ServerRangeSchema,
  system: ContainerSystemRefSchema,
  container: ServerContainerSchema,
  series: ContainerSeriesSchema,
});

export type ContainerDetail = z.infer<typeof ContainerDetailSchema>;

export const ContainerLogsSchema = z.object({
  available: z.boolean(),
  logs: z.string(),
  truncated: z.optional(z.boolean()),
  reason: z.optional(z.string()),
});

export type ContainerLogs = z.infer<typeof ContainerLogsSchema>;

export const ContainerInspectInfoSchema = z.object({
  id: text,
  name: z.optional(text),
  image: z.optional(text),
  imageId: z.optional(text),
  created: z.optional(instant),
  platform: z.optional(text),
  state: z.optional(
    z.object({
      status: z.optional(text),
      running: z.optional(z.boolean()),
      paused: z.optional(z.boolean()),
      restarting: z.optional(z.boolean()),
      oomKilled: z.optional(z.boolean()),
      exitCode: z.optional(z.int()),
      startedAt: z.optional(instant),
      finishedAt: z.optional(instant),
      restartCount: z.optional(z.int()),
      health: z.optional(text),
      failingStreak: z.optional(z.int()),
    }),
  ),
  restartPolicy: z.optional(
    z.object({
      name: z.optional(text),
      maxRetries: z.optional(z.int()),
    }),
  ),
  command: z.optional(z.array(z.string().check(z.maxLength(500))).check(z.maxLength(64))),
  entrypoint: z.optional(z.array(z.string().check(z.maxLength(500))).check(z.maxLength(32))),
  workingDir: z.optional(text),
  user: z.optional(text),
  networkMode: z.optional(text),
  networks: z
    .array(
      z.object({
        name: text,
        ipAddress: z.optional(text),
        gateway: z.optional(text),
      }),
    )
    .check(z.maxLength(32)),
  ports: z
    .array(
      z.object({
        containerPort: text,
        hostIp: z.optional(text),
        hostPort: z.optional(text),
      }),
    )
    .check(z.maxLength(64)),
  mounts: z
    .array(
      z.object({
        type: z.optional(text),
        source: z.optional(z.string().check(z.maxLength(500))),
        destination: z.string().check(z.maxLength(500)),
        mode: z.optional(text),
        rw: z.optional(z.boolean()),
      }),
    )
    .check(z.maxLength(64)),
  compose: z.optional(
    z.object({
      project: z.optional(text),
      service: z.optional(text),
      workingDir: z.optional(z.string().check(z.maxLength(500))),
    }),
  ),
});

export type ContainerInspectInfo = z.infer<typeof ContainerInspectInfoSchema>;

export const ContainerInspectSchema = z.object({
  available: z.boolean(),
  reason: z.optional(z.string()),
  info: z.optional(ContainerInspectInfoSchema),
});

export type ContainerInspect = z.infer<typeof ContainerInspectSchema>;

export const ServerAlertSchema = z.object({
  system: id,
  name: text,
  kind: z.enum(['down', 'disk', 'container']),
  disk: z.optional(text),
  container: z.optional(text),
  percent: z.optional(amount),
  since: instant,
});

export type ServerAlert = z.infer<typeof ServerAlertSchema>;

export const serverAlerts = (
  systems: readonly ServerSystem[],
  since: (key: string) => string,
  containersBySystem?: ReadonlyMap<string, readonly ServerContainer[]>,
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

    const diskAlerts: ServerAlert[] = disks.flatMap((disk) =>
      disk.percent >= DISK_FULL_PERCENT
        ? [{ ...base, kind: 'disk', ...disk, since: since(`${system.id}:disk:${disk.disk ?? ''}`) }]
        : [],
    );

    const containerAlerts: ServerAlert[] = (containersBySystem?.get(system.id) ?? [])
      .filter((container) => container.health === 'unhealthy')
      .map((container) => ({
        ...base,
        kind: 'container',
        container: container.name,
        since: since(`${system.id}:container:${container.name}`),
      }));

    return [...diskAlerts, ...containerAlerts];
  });

const diskName = (alert: ServerAlert) =>
  alert.disk ? `${alert.name}'s ${alert.disk} disk` : `${alert.name}'s disk`;

const alertTitle = (alert: ServerAlert) => {
  if (alert.kind === 'down') return `${alert.name} is down`;

  if (alert.kind === 'container') return `${alert.container ?? 'A container'} is unhealthy`;

  return `${diskName(alert)} is full`;
};

const alertAction = (alert: ServerAlert) => {
  if (alert.kind === 'down') return 'Check the server';

  if (alert.kind === 'container') return 'Check the container';

  return 'Free up space';
};

const alertReason = (alert: ServerAlert) => {
  if (alert.kind === 'down') return 'Beszel lost touch with it';

  if (alert.kind === 'container') return `Reported unhealthy on ${alert.name}`;

  return `${Math.round(alert.percent ?? 0)}% full`;
};

export const serverNeeds = (alerts: readonly ServerAlert[] | undefined): NeedsYouItem[] =>
  (alerts ?? []).map((alert) => ({
    id: `server:${alert.system}:${alert.kind}${alert.disk ? `:${alert.disk}` : ''}${alert.container ? `:${alert.container}` : ''}`,
    kind: 'server',
    state: 'server',
    label: alert.name,
    title: alertTitle(alert),
    action: alertAction(alert),
    reason: alertReason(alert),
    target: { kind: 'server', id: alert.system },
    pulls: [],
    version: `${alert.kind}@${alert.since}`,
  }));
