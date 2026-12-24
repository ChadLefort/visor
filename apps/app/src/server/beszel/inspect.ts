import type { ContainerInspectInfo } from '@visor/shared/integrations/beszel';
import { SERVER_TEXT_MAX } from '@visor/shared/integrations/beszel-system';
import * as z from 'zod';

const MAX_LOG_CHARS = 256 * 1024;
const MAX_ARG_CHARS = 500;
const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);

const ANSI_ESCAPE = new RegExp(
  `${ESC}\\[[0-9;]*[a-zA-Z]|${ESC}\\][^${BEL}]*${BEL}|${ESC}[@-Z\\\\-_]`,
  'g',
);

const RecordSchema = z.record(z.string(), z.unknown());

const asRecord = (value: unknown): Record<string, unknown> | undefined => {
  const parsed = RecordSchema.safeParse(value);

  return parsed.success ? parsed.data : undefined;
};

const str = (value: unknown, max = SERVER_TEXT_MAX): string | undefined => {
  if (typeof value !== 'string') return undefined;

  const trimmed = value.trim();

  return trimmed ? trimmed.slice(0, max) : undefined;
};

const bool = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

const int = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : undefined;

const instant = (value: unknown): string | undefined => {
  const raw = str(value, 40);

  if (!raw || raw.startsWith('0001-01-01')) return undefined;

  return raw;
};

const stringList = (value: unknown, limit: number): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;

  const items = value
    .filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
    .slice(0, limit)
    .map((entry) => entry.slice(0, MAX_ARG_CHARS));

  return items.length ? items : undefined;
};

const parseNetworks = (raw: unknown): ContainerInspectInfo['networks'] => {
  const map = asRecord(raw);

  if (!map) return [];

  return Object.entries(map)
    .slice(0, 32)
    .map(([name, value]) => {
      const entry = asRecord(value);
      const ipAddress = str(entry?.IPAddress);
      const gateway = str(entry?.Gateway);

      return {
        name: name.slice(0, SERVER_TEXT_MAX),
        ...(ipAddress ? { ipAddress } : {}),
        ...(gateway ? { gateway } : {}),
      };
    });
};

const parsePorts = (raw: unknown): ContainerInspectInfo['ports'] => {
  const map = asRecord(raw);

  if (!map) return [];

  const ports: ContainerInspectInfo['ports'] = [];

  for (const [containerPort, bindings] of Object.entries(map)) {
    if (ports.length >= 64) break;

    if (Array.isArray(bindings) && bindings.length > 0) {
      for (const binding of bindings) {
        if (ports.length >= 64) break;

        const record = asRecord(binding);
        const hostIp = str(record?.HostIp);
        const hostPort = str(record?.HostPort);

        ports.push({
          containerPort: containerPort.slice(0, SERVER_TEXT_MAX),
          ...(hostIp ? { hostIp } : {}),
          ...(hostPort ? { hostPort } : {}),
        });
      }
    } else {
      ports.push({ containerPort: containerPort.slice(0, SERVER_TEXT_MAX) });
    }
  }

  return ports;
};

const parseMounts = (raw: unknown): ContainerInspectInfo['mounts'] => {
  if (!Array.isArray(raw)) return [];

  const mounts: ContainerInspectInfo['mounts'] = [];

  for (const item of raw) {
    if (mounts.length >= 64) break;

    const record = asRecord(item);
    const destination = str(record?.Destination, MAX_ARG_CHARS);

    if (!destination) continue;

    const type = str(record?.Type);
    const source = str(record?.Source, MAX_ARG_CHARS);
    const mode = str(record?.Mode);
    const rw = bool(record?.RW);

    mounts.push({
      ...(type ? { type } : {}),
      ...(source ? { source } : {}),
      destination,
      ...(mode ? { mode } : {}),
      ...(rw !== undefined ? { rw } : {}),
    });
  }

  return mounts;
};

const parseState = (
  rawState: unknown,
  restartCount: number | undefined,
): ContainerInspectInfo['state'] => {
  const record = asRecord(rawState);

  if (!record && restartCount === undefined) return undefined;

  const health = asRecord(record?.Health);
  const status = str(record?.Status);
  const running = bool(record?.Running);
  const paused = bool(record?.Paused);
  const restarting = bool(record?.Restarting);
  const oomKilled = bool(record?.OOMKilled);
  const exitCode = int(record?.ExitCode);
  const startedAt = instant(record?.StartedAt);
  const finishedAt = instant(record?.FinishedAt);
  const healthStatus = str(health?.Status);
  const failingStreak = int(health?.FailingStreak);

  return {
    ...(status ? { status } : {}),
    ...(running !== undefined ? { running } : {}),
    ...(paused !== undefined ? { paused } : {}),
    ...(restarting !== undefined ? { restarting } : {}),
    ...(oomKilled !== undefined ? { oomKilled } : {}),
    ...(exitCode !== undefined ? { exitCode } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    ...(restartCount !== undefined ? { restartCount } : {}),
    ...(healthStatus ? { health: healthStatus } : {}),
    ...(failingStreak !== undefined && failingStreak > 0 ? { failingStreak } : {}),
  };
};

const parseCompose = (rawLabels: unknown): ContainerInspectInfo['compose'] => {
  const labels = asRecord(rawLabels);

  if (!labels) return undefined;

  const project = str(labels['com.docker.compose.project']);
  const service = str(labels['com.docker.compose.service']);
  const workingDir = str(labels['com.docker.compose.project.working_dir'], MAX_ARG_CHARS);

  if (!project && !service && !workingDir) return undefined;

  return {
    ...(project ? { project } : {}),
    ...(service ? { service } : {}),
    ...(workingDir ? { workingDir } : {}),
  };
};

const shortHash = (value: unknown) => {
  const raw = str(value);

  if (!raw) return undefined;

  const clean = raw.replace(/^sha256:/, '');

  return clean.length > 12 ? clean.slice(0, 12) : clean;
};

const parseRestartPolicy = (raw: unknown) => {
  const record = asRecord(raw);
  const name = str(record?.Name);
  const maxRetries = int(record?.MaximumRetryCount);

  return name || maxRetries !== undefined
    ? {
        ...(name ? { name } : {}),
        ...(maxRetries !== undefined && maxRetries > 0 ? { maxRetries } : {}),
      }
    : undefined;
};

export const parseContainerInspect = (
  raw: string,
  fallbackId: string,
): ContainerInspectInfo | undefined => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }

  const root = asRecord(parsed);

  if (!root) return undefined;

  const config = asRecord(root.Config);
  const hostConfig = asRecord(root.HostConfig);
  const networkSettings = asRecord(root.NetworkSettings);

  const id = shortHash(root.Id) ?? fallbackId.slice(0, SERVER_TEXT_MAX);
  const name = str(root.Name)?.replace(/^\/+/, '');
  const image = str(config?.Image) ?? str(root.ImageName);
  const imageId = shortHash(root.Image);
  const created = instant(root.Created);
  const platform = str(root.Platform);
  const state = parseState(root.State, int(root.RestartCount));
  const restartPolicy = parseRestartPolicy(hostConfig?.RestartPolicy);
  const command = stringList(config?.Cmd, 64);
  const entrypoint = stringList(config?.Entrypoint, 32);
  const workingDir = str(config?.WorkingDir);
  const user = str(config?.User);
  const networkMode = str(hostConfig?.NetworkMode);
  const compose = parseCompose(config?.Labels);

  return {
    id,
    ...(name ? { name } : {}),
    ...(image ? { image } : {}),
    ...(imageId ? { imageId } : {}),
    ...(created ? { created } : {}),
    ...(platform ? { platform } : {}),
    ...(state ? { state } : {}),
    ...(restartPolicy ? { restartPolicy } : {}),
    ...(command ? { command } : {}),
    ...(entrypoint ? { entrypoint } : {}),
    ...(workingDir ? { workingDir } : {}),
    ...(user ? { user } : {}),
    ...(networkMode ? { networkMode } : {}),
    networks: parseNetworks(networkSettings?.Networks),
    ports: parsePorts(networkSettings?.Ports),
    mounts: parseMounts(root.Mounts),
    ...(compose ? { compose } : {}),
  };
};

export const sanitizeContainerLogs = (raw: string): { logs: string; truncated: boolean } => {
  const cleaned = raw.replace(ANSI_ESCAPE, '').replaceAll('\r\n', '\n').replaceAll('\r', '\n');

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
