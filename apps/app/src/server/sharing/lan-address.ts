import type { NetworkInterfaceInfo } from 'node:os';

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

export type MacDefaultRoute = {
  interface?: string;
  gateway?: string;
};

const parseMacRoute = (stdout: string): MacDefaultRoute => {
  const interfaces = [...stdout.matchAll(/^\s*interface:\s*(\S+)\s*$/gm)];

  return {
    interface: interfaces.length === 1 ? interfaces[0]?.[1] : undefined,
    gateway: /^\s*gateway:\s*(\S+)\s*$/m.exec(stdout)?.[1],
  };
};

export const readMacDefaultRoute = async (run = runCommand) =>
  parseMacRoute(await run('/sbin/route', ['-n', 'get', 'default']));

const macAddress = async (run: typeof runCommand) => {
  const { interface: name } = await readMacDefaultRoute(run);

  if (!name || !/^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(name)) {
    throw new Error('Cannot identify the active default-route interface. Use share --address IP.');
  }

  return run('/usr/sbin/ipconfig', ['getifaddr', name]);
};

/** The Mac's default-route gateway on the LAN, the router; none while it isn't on a network. */
export const macGateway = async (run = runCommand) => {
  // route fails with no default route, as before the network is up.
  const { gateway } = await readMacDefaultRoute(run).catch((): MacDefaultRoute => ({}));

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

/**
 * An IPv6 address on the interface with this IPv4 one: its link-local address, or another when it
 * has none. A `.local` name with no IPv6 address keeps macOS waiting seconds for one on each lookup.
 */
export const ipv6Beside = (
  ipv4: string,
  interfaces: Partial<Record<string, NetworkInterfaceInfo[]>>,
) => {
  const own = Object.values(interfaces).find((items) =>
    items?.some((item) => item.family === 'IPv4' && item.address === ipv4),
  );

  const ipv6 = own?.filter((item) => item.family === 'IPv6' && !item.internal) ?? [];

  return (ipv6.find((item) => item.address.startsWith('fe80:')) ?? ipv6[0])?.address;
};
