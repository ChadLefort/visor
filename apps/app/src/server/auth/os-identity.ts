import { hashKey } from '~/server/auth/key-hash';
import { capture } from '~/server/processes/capture';

import type { LocalIdentity } from './local-device';

const macDeviceId = async () => {
  const { ok, stdout } = await capture(
    ['/usr/sbin/ioreg', '-rd1', '-c', 'IOPlatformExpertDevice'],
    {
      timeout: 3000,
      maxBuffer: 65_536,
      env: { PATH: '/usr/bin:/bin:/usr/sbin' },
    },
  );

  if (!ok) return undefined;

  return stdout.match(/"IOPlatformUUID"\s*=\s*"([A-Fa-f0-9-]{36})"/)?.[1]?.toLowerCase();
};

// Linux has no hardware UUID readable without root; systemd's machine ID is stable per install.
const linuxDeviceId = async () => {
  const id = (await Bun.file('/etc/machine-id').text()).trim();

  return /^[a-f0-9]{32}$/.test(id) ? id : undefined;
};

const DEVICE_IDS: Partial<Record<NodeJS.Platform, () => Promise<string | undefined>>> = {
  darwin: macDeviceId,
  linux: linuxDeviceId,
};

export const readOsIdentityProvider = async (): Promise<() => Promise<LocalIdentity>> => {
  const readDeviceId = DEVICE_IDS[process.platform];

  if (!readDeviceId || !process.getuid) {
    throw new Error('Trusted local identity requires macOS or Linux.');
  }

  let id: string | undefined;

  try {
    id = await readDeviceId();
  } catch {
    throw new Error('The OS device identity could not be verified.');
  }

  if (!id) throw new Error('The OS device identity could not be verified.');

  const device = hashKey(id);

  return async () => {
    const uid = process.getuid?.();

    if (uid === undefined) throw new Error('The OS owner could not be verified.');

    return { uid, device };
  };
};

export const lazyOsIdentity = () => {
  let provider: ReturnType<typeof readOsIdentityProvider> | undefined;

  return async () => (await (provider ??= readOsIdentityProvider()))();
};
