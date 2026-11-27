import { capture } from '@/server/processes/capture';

import { isLanAddress } from './rules';

const runCommand = async (file: string, args: string[]) => {
  const { ok, stdout } = await capture([file, ...args], {
    env: process.env,
    timeout: 3000,
    maxBuffer: 8192,
  });

  if (!ok) throw new Error(`${file} failed.`);

  return stdout;
};

const macAddress = async (run: typeof runCommand) => {
  const route = await run('/sbin/route', ['-n', 'get', 'default']);
  const interfaces = [...route.matchAll(/^\s*interface:\s*(\S+)\s*$/gm)];
  const name = interfaces[0]?.[1];

  if (interfaces.length !== 1 || !name || !/^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(name)) {
    throw new Error('Cannot identify the active default-route interface. Use share --address IP.');
  }

  return run('/usr/sbin/ipconfig', ['getifaddr', name]);
};

/** The Mac's default-route gateway on the LAN, the router; none while it isn't on a network. */
export const macGateway = async (run = runCommand) => {
  // route fails with no default route, as before the network is up.
  const route = await run('/sbin/route', ['-n', 'get', 'default']).catch(() => '');
  const gateway = /^\s*gateway:\s*(\S+)\s*$/m.exec(route)?.[1];

  return gateway && isLanAddress(gateway) ? gateway : undefined;
};

// Looking up the route to a public address sends nothing; its source is the default-route address.
const linuxAddress = async (run: typeof runCommand) =>
  (await run('/usr/sbin/ip', ['-4', 'route', 'get', '1.1.1.1'])).match(/\bsrc (\S+)/)?.[1] ?? '';

const ADDRESSES: Partial<Record<string, (run: typeof runCommand) => Promise<string>>> = {
  darwin: macAddress,
  linux: linuxAddress,
};

export const discoverLanAddress = async (
  dependencies: { platform?: string; run?: typeof runCommand } = {},
) => {
  const read = ADDRESSES[dependencies.platform ?? process.platform];

  if (!read) {
    throw new Error(
      'Automatic LAN address discovery requires macOS or Linux. Use share --address IP.',
    );
  }

  const address = (await read(dependencies.run ?? runCommand)).trim();

  if (!isLanAddress(address)) {
    throw new Error(
      'The active default-route interface has no usable IPv4 address. Use share --address IP.',
    );
  }

  return address;
};
