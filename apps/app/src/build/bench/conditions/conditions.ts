import { cpus, loadavg } from 'node:os';

import { readMachineState, worstState } from './machine-state';
import type { MachineState } from './machine-state';

// oxlint-disable-next-line visor/comments -- mac-m1's own load on quiet nights
// The share of its cores a machine may be using and still count as quiet. mac-m1's quiet nights
// settle between 2.7 and 5 on 10 cores, still falling from the build before them.
const QUIET_SHARE = 0.35;

const SETTLE_CHECKS = 36;
const SETTLE_CHECK_MS = 5000;
const NOTE_MS = 30_000;

const quietLoad = (cores: number) => cores * QUIET_SHARE;

type Machine = { load: number; cores: number; state?: MachineState };

export const unfit = ({ load, cores, state }: Machine) => [
  ...(load > quietLoad(cores)
    ? [`the load is ${load.toFixed(1)}, above ${quietLoad(cores).toFixed(1)} on ${cores} cores`]
    : []),
  ...(state?.lowPower ? ['low power mode is on'] : []),
  // oxlint-disable-next-line visor/comments -- macOS thermal pressure levels
  // 0 is nominal; from 1, moderate, macOS is holding the machine back for heat.
  ...(state && state.thermalPressure > 0
    ? [`the machine is throttling for heat (thermal pressure ${state.thermalPressure})`]
    : []),
];

export class MachineUnfit extends Error {}

const now = (): Machine => ({
  load: loadavg()[0],
  cores: cpus().length,
  state: readMachineState(),
});

const settled = async (met: () => boolean) => {
  for (let check = 0; check < SETTLE_CHECKS; check += 1) {
    if (met()) return;

    await Bun.sleep(SETTLE_CHECK_MS);
  }
};

const warnIfBusy = (load: number, progress: (message: string) => void) => {
  if (load > cpus().length) {
    progress(
      `bench: the machine is busy (load ${load.toFixed(1)} on ${cpus().length} cores), so timings will be noisy.`,
    );
  }
};

export type MachineWatch = {
  ready: (stage: 'start' | 'built') => Promise<void>;
  nextPart: () => Promise<void>;
  stop: () => { load: number; state?: MachineState };
};

const warningWatch = (progress: (message: string) => void): MachineWatch => {
  const initial = loadavg()[0];
  let load = initial;
  const state = readMachineState();

  warnIfBusy(load, progress);

  return {
    // The load from other work is what the machine carries as measuring begins: the bench's own demo,
    // Chrome and streaming raise it while it runs, so a peak would always look busy on a small machine.
    ready: async (stage) => {
      const quiet = cpus().length / 2;

      if (stage === 'start' || initial > quiet) return;

      await settled(() => loadavg()[0] <= quiet);
      load = loadavg()[0];
    },
    nextPart: async () => {},
    stop: () => {
      warnIfBusy(load, progress);

      return { load, state: worstState(state, readMachineState()) };
    },
  };
};

const refusingWatch = (): MachineWatch => {
  let { load, state } = now();

  const timer = setInterval(() => {
    state = worstState(state, readMachineState());
  }, NOTE_MS);

  return {
    ready: async () => {
      let machine = now();

      await settled(() => {
        machine = now();

        return !unfit(machine).length || machine.state?.lowPower === true;
      });

      const reasons = unfit(machine);

      if (reasons.length) {
        throw new MachineUnfit(`This machine isn't fit to measure on: ${reasons.join('; ')}.`);
      }

      ({ load, state } = machine);
    },
    nextPart: async () => {
      await settled(() => !unfit(now()).length);
      load = Math.max(load, loadavg()[0]);
    },
    stop: () => {
      clearInterval(timer);

      return { load, state: worstState(state, readMachineState()) };
    },
  };
};

export const watchMachine = (
  refuses: boolean,
  progress: (message: string) => void,
): MachineWatch => (refuses ? refusingWatch() : warningWatch(progress));
