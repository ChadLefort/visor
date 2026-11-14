import type { Device } from '@visor/shared/devices';
import { DeviceIdSchema } from '@visor/shared/devices';
import * as z from 'zod/mini';

const SimctlListSchema = z.object({
  devices: z.record(
    z.string(),
    z.array(
      z.object({
        udid: z.string(),
        name: z.string(),
        state: z.string(),
        isAvailable: z.optional(z.boolean()),
      }),
    ),
  ),
});

const IOS_RUNTIME = /SimRuntime\.iOS-(\d+)-(\d+)$/;

/** iOS simulators from `simctl list -j devices`, booted first; watch and TV runtimes left out. */
export const parseSimulators = (output: string): Device[] => {
  let json: unknown;

  try {
    json = JSON.parse(output);
  } catch {
    return [];
  }

  const parsed = SimctlListSchema.safeParse(json);

  if (!parsed.success) return [];

  return Object.entries(parsed.data.devices)
    .flatMap(([runtime, devices]) => {
      const match = IOS_RUNTIME.exec(runtime);

      if (!match) return [];

      return devices
        .filter(
          (device) => device.isAvailable !== false && DeviceIdSchema.safeParse(device.udid).success,
        )
        .map((device) => ({
          id: device.udid,
          name: device.name,
          platform: 'ios' as const,
          version: `iOS ${match[1]}.${match[2]}`,
          booted: device.state === 'Booted',
        }));
    })
    .sort((a, b) => Number(b.booted) - Number(a.booted));
};

const lines = (output: string) =>
  output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

/** AVD names from `emulator -list-avds`, which also prints INFO lines on some SDKs. */
export const parseAvds = (output: string) =>
  lines(output).filter((line) => !/^(INFO|WARNING|ERROR)\b/.test(line) && !line.includes(' '));

/** Running emulators' serials from `adb devices`; physical phones and offline ones left out. */
export const parseAdbDevices = (output: string) =>
  lines(output)
    .map((line) => line.split(/\s+/))
    .filter(([serial, state]) => serial?.startsWith('emulator-') && state === 'device')
    .map(([serial]) => serial as string);

/** The AVD a running emulator was started from, from `adb emu avd name`'s first line. */
export const parseAvdName = (output: string) => lines(output)[0];

export const AVD_PREFIX = 'avd:';

/** Every AVD, as its running emulator's serial when it's up and by name when it's not. */
export const androidDevices = (avds: string[], running: { serial: string; avd?: string }[]) => {
  const devices: Device[] = running.map(({ serial, avd }) => ({
    id: serial,
    name: avd ?? serial,
    platform: 'android',
    version: 'Android',
    booted: true,
  }));

  for (const avd of avds) {
    const id = `${AVD_PREFIX}${avd}`;

    if (!running.some((device) => device.avd === avd) && DeviceIdSchema.safeParse(id).success)
      devices.push({
        id,
        name: avd.replaceAll('_', ' '),
        platform: 'android',
        version: 'Android',
        booted: false,
      });
  }

  return devices;
};
