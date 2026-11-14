import { type ServerRange } from '@visor/shared/integrations/beszel';
import { formatPercent, formatUsage } from '@visor/shared/integrations/beszel-format';
import { DISK_WARN_PERCENT, type ServerSystem } from '@visor/shared/integrations/beszel-system';

export const RANGE_LABELS: Record<ServerRange, string> = {
  '1h': '1 hour',
  '12h': '12 hours',
  '24h': '24 hours',
  '1w': '1 week',
  '30d': '30 days',
};

/** The span the charts cover, as phrased after them: `CPU, last hour`. */
export const RANGE_SPANS: Record<ServerRange, string> = {
  '1h': 'last hour',
  '12h': 'last 12 hours',
  '24h': 'last 24 hours',
  '1w': 'last week',
  '30d': 'last 30 days',
};

/** What's worth a look before it lands in Needs you: a system down, or a disk filling up. */
export const systemNotices = (systems: readonly ServerSystem[]) =>
  systems.flatMap((system) => {
    if (system.status === 'down')
      return [{ system, text: `${system.name} is down. Beszel has lost touch with it.` }];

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

    return disks.map((text) => ({ system, text }));
  });
