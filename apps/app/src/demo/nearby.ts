import { VISOR_SERVICE } from '@visor/shared/network-names';

import { ADVERT_VERSION } from '@/server/sharing/advertise';
import type { MdnsTools } from '@/server/sharing/mdns';

import { PEER } from './linked';

// GLaDOS is the one Visor the demo finds sharing on its network, whatever the real network holds.
// Its address is under aperture.example, which never resolves, so linking it reaches nothing.
const HOST = new URL(PEER.url).hostname;

const TXT = Object.entries({
  id: '676c61646f730001',
  v: ADVERT_VERSION,
  url: PEER.url,
  name: PEER.name,
  icon: 'server',
}).map(([key, value]) => `${key}=${value}`);

// What each platform's browser prints for it, by the flag it's asked with: Bonjour's `dns-sd -B`
// its name and `dns-sd -L` its TXT pairs, and Avahi's `avahi-browse -rpt` both on one line.
const ANSWERS: Record<string, string> = {
  '-B': `12:00:00.000  Add  3  6  local.  ${VISOR_SERVICE}.  ${PEER.name}`,
  '-L': `12:00:00.000  ${PEER.name}.${VISOR_SERVICE}.local. can be reached at ${HOST}.:443\n ${TXT.join(' ')}`,
  '-rpt': `=;demo;IPv4;${PEER.name};${VISOR_SERVICE};local;${HOST};192.0.2.1;443;${TXT.map((pair) => `"${pair}"`).join(' ')}`,
};

/**
 * The demo's mDNS for browsing and name checks, which runs nothing: it finds GLaDOS and every
 * network name free. Turning sharing on in the demo still publishes it on the real network.
 */
export const demoMdnsTools: MdnsTools = {
  platform: process.platform,
  which: (name) => (name === 'avahi-browse' ? name : undefined),
  stopMatching: () => {},
  run: async ([, flag = '']) => ANSWERS[flag] ?? '',
};
