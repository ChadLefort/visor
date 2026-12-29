import type { ContainerInspectInfo } from '@visor/shared/integrations/beszel';
import { SERVER_TEXT_MAX } from '@visor/shared/integrations/beszel-system';
import * as z from 'zod';

const MAX_LOG_CHARS = 256 * 1024;
const MAX_ARG_CHARS = 500;
const MAX_NETWORKS = 32;
const MAX_ENTRIES = 64;

const text = (max = SERVER_TEXT_MAX) =>
  z
    .string()
    .transform((value) => value.trim().slice(0, max) || undefined)
    .optional()
    .catch(undefined);

const flag = z.boolean().optional().catch(undefined);
const whole = z.number().transform(Math.trunc).optional().catch(undefined);

const positive = whole.transform((value) => (value && value > 0 ? value : undefined));

// oxlint-disable-next-line visor/comments -- how Docker reports a missing time
// Docker writes a time that never came as year 1.
const instant = text(40).transform((value) =>
  value?.startsWith('0001-01-01') ? undefined : value,
);

const shortHash = text().transform((value) => value?.replace(/^sha256:/, '').slice(0, 12));

const args = (limit: number) =>
  z
    .array(z.unknown())
    .transform((values) => {
      const items = values
        .filter((value): value is string => typeof value === 'string' && value !== '')
        .slice(0, limit)
        .map((value) => value.slice(0, MAX_ARG_CHARS));

      return items.length ? items : undefined;
    })
    .optional()
    .catch(undefined);

const part = <Shape extends z.ZodRawShape>(shape: Shape) =>
  z.object(shape).optional().catch(undefined);

const PortBindingSchema = part({ HostIp: text(), HostPort: text() });

const InspectSchema = z.object({
  Id: shortHash,
  Name: text().transform((value) => value?.replace(/^\/+/, '') || undefined),
  Image: shortHash,
  ImageName: text(),
  Created: instant,
  Platform: text(),
  RestartCount: whole,
  State: part({
    Status: text(),
    Running: flag,
    Paused: flag,
    Restarting: flag,
    OOMKilled: flag,
    ExitCode: whole,
    StartedAt: instant,
    FinishedAt: instant,
    Health: part({ Status: text(), FailingStreak: positive }),
  }),
  Config: part({
    Image: text(),
    Cmd: args(64),
    Entrypoint: args(32),
    WorkingDir: text(),
    User: text(),
    Labels: part({
      'com.docker.compose.project': text(),
      'com.docker.compose.service': text(),
      'com.docker.compose.project.working_dir': text(MAX_ARG_CHARS),
    }),
  }),
  HostConfig: part({
    NetworkMode: text(),
    RestartPolicy: part({ Name: text(), MaximumRetryCount: whole }),
  }),
  NetworkSettings: part({
    Networks: z.record(z.string(), part({ IPAddress: text(), Gateway: text() })).catch({}),
    Ports: z.record(z.string(), z.array(PortBindingSchema).catch([])).catch({}),
  }),
  Mounts: z
    .array(
      part({
        Type: text(),
        Source: text(MAX_ARG_CHARS),
        Destination: text(MAX_ARG_CHARS),
        Mode: text(),
        RW: flag,
      }),
    )
    .catch([]),
});

type Inspected = z.infer<typeof InspectSchema>;

const networksOf = (settings: Inspected['NetworkSettings']): ContainerInspectInfo['networks'] =>
  Object.entries(settings?.Networks ?? {})
    .slice(0, MAX_NETWORKS)
    .map(([name, network]) => ({
      name: name.slice(0, SERVER_TEXT_MAX),
      ipAddress: network?.IPAddress,
      gateway: network?.Gateway,
    }));

const portsOf = (settings: Inspected['NetworkSettings']): ContainerInspectInfo['ports'] =>
  Object.entries(settings?.Ports ?? {})
    .flatMap(([port, bindings]) =>
      (bindings.length ? bindings : [undefined]).map((binding) => ({
        containerPort: port.slice(0, SERVER_TEXT_MAX),
        hostIp: binding?.HostIp,
        hostPort: binding?.HostPort,
      })),
    )
    .slice(0, MAX_ENTRIES);

const mountsOf = (mounts: Inspected['Mounts']): ContainerInspectInfo['mounts'] =>
  mounts
    .flatMap((mount) =>
      mount?.Destination
        ? {
            type: mount.Type,
            source: mount.Source,
            destination: mount.Destination,
            mode: mount.Mode,
            rw: mount.RW,
          }
        : [],
    )
    .slice(0, MAX_ENTRIES);

const stateOf = ({ State: state, RestartCount }: Inspected): ContainerInspectInfo['state'] =>
  state || RestartCount !== undefined
    ? {
        status: state?.Status,
        running: state?.Running,
        paused: state?.Paused,
        restarting: state?.Restarting,
        oomKilled: state?.OOMKilled,
        exitCode: state?.ExitCode,
        startedAt: state?.StartedAt,
        finishedAt: state?.FinishedAt,
        restartCount: RestartCount,
        health: state?.Health?.Status,
        failingStreak: state?.Health?.FailingStreak,
      }
    : undefined;

const composeOf = (config: Inspected['Config']): ContainerInspectInfo['compose'] => {
  const project = config?.Labels?.['com.docker.compose.project'];
  const service = config?.Labels?.['com.docker.compose.service'];
  const workingDir = config?.Labels?.['com.docker.compose.project.working_dir'];

  return project || service || workingDir ? { project, service, workingDir } : undefined;
};

const restartPolicyOf = (host: Inspected['HostConfig']): ContainerInspectInfo['restartPolicy'] => {
  const { Name: name, MaximumRetryCount: retries } = host?.RestartPolicy ?? {};

  return name || retries !== undefined
    ? { name, maxRetries: retries && retries > 0 ? retries : undefined }
    : undefined;
};

const parsedJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

export const parseContainerInspect = (
  raw: string,
  fallbackId: string,
): ContainerInspectInfo | undefined => {
  const { data } = InspectSchema.safeParse(parsedJson(raw));

  if (!data) return undefined;

  const { Config: config, HostConfig: host, NetworkSettings: network } = data;

  return {
    id: data.Id ?? fallbackId.slice(0, SERVER_TEXT_MAX),
    name: data.Name,
    image: config?.Image ?? data.ImageName,
    imageId: data.Image || undefined,
    created: data.Created,
    platform: data.Platform,
    state: stateOf(data),
    restartPolicy: restartPolicyOf(host),
    command: config?.Cmd,
    entrypoint: config?.Entrypoint,
    workingDir: config?.WorkingDir,
    user: config?.User,
    networkMode: host?.NetworkMode,
    networks: networksOf(network),
    ports: portsOf(network),
    mounts: mountsOf(data.Mounts),
    compose: composeOf(config),
  };
};

export const sanitizeContainerLogs = (raw: string): { logs: string; truncated: boolean } => {
  const cleaned = Bun.stripANSI(raw).replaceAll('\r\n', '\n').replaceAll('\r', '\n');

  if (cleaned.length <= MAX_LOG_CHARS) {
    return { logs: cleaned, truncated: false };
  }

  const tail = cleaned.slice(-MAX_LOG_CHARS);
  const breakAt = tail.indexOf('\n');

  return {
    logs: breakAt > 0 && breakAt < 4096 ? tail.slice(breakAt + 1) : tail,
    truncated: true,
  };
};
