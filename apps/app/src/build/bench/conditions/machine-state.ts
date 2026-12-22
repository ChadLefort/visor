import { loadavg } from 'node:os';

import * as z from 'zod/mini';

import { parseMachineState } from './parse-machine-state';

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
