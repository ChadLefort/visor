import { isIPv4 } from 'node:net';
import { join } from 'node:path';

/** A single-label lowercase `.local` name, which is what mDNS advertises. */
export const LOCAL_HOSTNAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/;

export const DEFAULT_HOSTNAME = 'visor.local';

/** An IPv4 address another device on the LAN can reach: not unspecified, loopback or multicast. */
export const isLanAddress = (address: string) => {
  const first = Number(address.split('.')[0]);

  return isIPv4(address) && first !== 0 && first !== 127 && first < 224;
};

/** Where a profile keeps the certificate and key LAN sharing serves. */
export const sharingTlsFiles = (root: string) => {
  const folder = join(root, 'credentials/tls');

  return {
    folder,
    certificate: join(folder, 'visor.pem'),
    privateKey: join(folder, 'visor-key.pem'),
  };
};
