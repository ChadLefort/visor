import { X509Certificate } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { join } from 'node:path';

import { LABEL_MAX } from '@visor/shared/network-names';

/** A single-label lowercase `.local` name, which is what mDNS advertises. */
export const LOCAL_HOSTNAME = new RegExp(
  `^[a-z0-9](?:[a-z0-9-]{0,${LABEL_MAX - 2}}[a-z0-9])?\\.local$`,
);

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

/**
 * The .local name the sharing certificate was made for. A second computer on the LAN gets its own,
 * like visor-imac.local, so restarts keep its name instead of taking visor.local again.
 */
export const certificateHostname = async (file: string) => {
  try {
    return new X509Certificate(await Bun.file(file).bytes()).subjectAltName
      ?.split(', ')
      .map((entry) => /^DNS:(.+)$/.exec(entry)?.[1])
      .find((name) => name !== undefined && LOCAL_HOSTNAME.test(name));
  } catch {
    // An unreadable certificate cannot supply a verified sharing hostname.
    return undefined;
  }
};
