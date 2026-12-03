import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Device } from '@visor/shared/devices';
import { WorkflowControlError } from '@visor/shared/responses';

import { captureBytes } from '~/server/processes/capture';

import { androidDevices, parseAdbDevices, parseAvdName, parseAvds, parseSimulators } from './list';
import { adbPath, emulatorPath, simctlPath, toolchainEnvironment } from './toolchain';
import type { DeviceToolchain } from './toolchain';

export type DeviceRunner = (
  command: string[],
  options: { env: Record<string, string>; timeout: number },
) => Promise<{ ok: boolean; stdout: Uint8Array<ArrayBuffer> }>;

const runTool: DeviceRunner = (command, options) =>
  captureBytes(command, { ...options, maxBuffer: 64 * 1024 * 1024 });

const LIST_TIMEOUT = 30_000;

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export const unavailable = (message: string) => new WorkflowControlError('unavailable', message);

type Tool = (command: string[]) => ReturnType<DeviceRunner>;

// simctl writes the screenshot to a file, which is read and removed.
const iosScreenshot = async (tool: Tool, developerDir: string, id: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-device-'));

  try {
    const path = join(directory, 'screen.png');

    const shot = await tool([simctlPath(developerDir), 'io', id, 'screenshot', '--type=png', path]);

    return shot.ok ? await Bun.file(path).bytes() : undefined;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

export const createDeviceCatalog = (
  probe: () => Promise<DeviceToolchain>,
  run: DeviceRunner = runTool,
) => {
  let known: DeviceToolchain = {};
  let listed: Device[] = [];

  const env = () => toolchainEnvironment(known);

  const tool = async (command: string[], timeout = LIST_TIMEOUT) =>
    run(command, { env: env(), timeout });

  const simulators = async () => {
    if (!known.developerDir) return [];

    const result = await tool([simctlPath(known.developerDir), 'list', '-j', 'devices']);

    return result.ok ? parseSimulators(text(result.stdout)) : [];
  };

  const emulators = async () => {
    if (!known.sdk) return [];

    const adb = adbPath(known.sdk);

    const [avds, attached] = await Promise.all([
      tool([emulatorPath(known.sdk), '-list-avds']),
      tool([adb, 'devices']),
    ]);

    const running = await Promise.all(
      parseAdbDevices(attached.ok ? text(attached.stdout) : '').map(async (serial) => {
        const name = await tool([adb, '-s', serial, 'emu', 'avd', 'name'], 5000);

        return { serial, avd: name.ok ? parseAvdName(text(name.stdout)) : undefined };
      }),
    );

    return androidDevices(avds.ok ? parseAvds(text(avds.stdout)) : [], running);
  };

  const list = async () => {
    known = await probe();

    const [ios, android] = await Promise.all([simulators(), emulators()]);

    listed = [...ios, ...android];

    return listed;
  };

  const refreshed = async (id: string) => {
    const device = (await list()).find((candidate) => candidate.id === id);

    if (!device) throw unavailable('That device is gone. Pick another.');

    return device;
  };

  return {
    list,
    toolchain: () => known,
    env,
    // Input arrives a frame at a time, so the last listing answers unless the device is new to it.
    find: async (id: string) =>
      listed.find((candidate) => candidate.id === id) ?? (await refreshed(id)),
    refreshed,
    shutdown: async ({ platform, id }: Device) => {
      if (platform === 'ios' && known.developerDir) {
        await tool([simctlPath(known.developerDir), 'shutdown', id]);
      } else if (platform === 'android' && known.sdk) {
        await tool([adbPath(known.sdk), '-s', id, 'emu', 'kill']);
      }
    },
    screenshot: async ({ platform, id }: Device) => {
      const shot =
        platform === 'ios' && known.developerDir
          ? await iosScreenshot(tool, known.developerDir, id)
          : platform === 'android' && known.sdk
            ? (await tool([adbPath(known.sdk), '-s', id, 'exec-out', 'screencap', '-p'])).stdout
            : undefined;

      if (!shot?.length) throw unavailable('Could not take a screenshot of the device.');

      return shot;
    },
  };
};
