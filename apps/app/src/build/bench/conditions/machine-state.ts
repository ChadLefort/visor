import { loadavg } from 'node:os';

import * as z from 'zod/mini';

export const MachineStateSchema = z.object({
  peakLoad: z.number(),
  lowPower: z.boolean(),
  thermalPressure: z.number(),
  // oxlint-disable-next-line visor/comments -- kern.memorystatus_level
  /** The share of memory macOS could still hand out, the figure `memory_pressure` prints. */
  freeMemoryPercent: z.number(),
  swapBytes: z.number(),
});

export type MachineState = z.infer<typeof MachineStateSchema>;

const read = (command: string[]) => {
  const ran = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'pipe' });

  if (ran.exitCode !== 0) throw new Error(`${command[0]} failed: ${ran.stderr.toString().trim()}`);

  return ran.stdout.toString();
};

const numberIn = (text: string, pattern: RegExp) => {
  const value = Number(pattern.exec(text)?.[1]);

  if (!Number.isFinite(value)) throw new Error(`Can't read the machine's state from ${text}`);

  return value;
};

export const parseMachineState = (
  power: string,
  thermal: string,
  memory: string,
  load: number,
): MachineState => ({
  peakLoad: load,
  // oxlint-disable-next-line visor/comments -- pmset names the setting powermode on Macs with a high power mode
  // 1 is low power under either name. A Mac with neither has no such mode.
  lowPower: /\b(?:low)?powermode\s+1\b/.test(power),
  thermalPressure: numberIn(thermal, /thermalpressurelevel\s+(\d+)/),
  freeMemoryPercent: numberIn(memory, /^(\d+)$/m),
  swapBytes: numberIn(memory, /used = ([\d.]+)M/) * 1024 ** 2,
});

export const readMachineState = (): MachineState | undefined =>
  process.platform === 'darwin'
    ? parseMachineState(
        read(['pmset', '-g']),
        read(['notifyutil', '-g', 'com.apple.system.thermalpressurelevel']),
        read(['sysctl', '-n', 'kern.memorystatus_level', 'vm.swapusage']),
        loadavg()[0],
      )
    : undefined;

export const worstState = (
  one: MachineState | undefined,
  other: MachineState | undefined,
): MachineState | undefined =>
  one && other
    ? {
        peakLoad: Math.max(one.peakLoad, other.peakLoad),
        lowPower: one.lowPower || other.lowPower,
        thermalPressure: Math.max(one.thermalPressure, other.thermalPressure),
        freeMemoryPercent: Math.min(one.freeMemoryPercent, other.freeMemoryPercent),
        swapBytes: Math.max(one.swapBytes, other.swapBytes),
      }
    : (one ?? other);
