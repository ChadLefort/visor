import { networkInterfaces } from 'node:os';

import { getLogger } from '@logtape/logtape';
import { HTTPS_SERVICE, VISOR_SERVICE } from '@visor/shared/network-names';
import { type Found, foundFrom } from '@visor/shared/sharing-adverts';

import { capture } from '~/server/processes/capture';
import { searchPath } from '~/server/setup/search-path';

import { avahiFound, browsedNames, lookedUpPairs } from './browse';
import { ipv6Beside } from './lan-address';

const logger = getLogger(['visor', 'sharing', 'mdns']);

export type Advert = {
  id: string;
  name: string;
  hostname: string;
  address: string;
  port: number;
  txt: Record<string, string>;
};

/** Runs a short-lived command and gives back what it printed, stopping it after `timeoutMs`. */
export type Run = (command: string[], timeoutMs: number) => Promise<string>;

const runForOutput: Run = async (command, timeoutMs) =>
  (
    await capture(command, {
      env: { PATH: `/usr/bin:/bin:${searchPath()}`, LC_ALL: 'C' },
      timeout: timeoutMs,
      maxBuffer: 65_536,
    })
  ).stdout;

export type MdnsTools = {
  platform: string;
  run: Run;
  which: (name: string) => string | undefined;
  stopMatching: (pattern: string) => void;
  /** This machine's network interfaces; tests pass a fake. */
  interfaces?: typeof networkInterfaces;
};

const DNS_SD = '/usr/bin/dns-sd';

// How long a question waits for the network's answers; mDNS has no "that's everyone".
const ASK_MS = 1500;
const AVAHI_RESOLVE_MS = 2000;
const AVAHI_BROWSE_MS = 3000;

const MOST = 20;

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;

// dns-sd -G prints one row per answer, like "12:00:00.456  Add  40000002  6  visor-lab.local.  10.0.1.20  120".
const dnsSdAddresses = (output: string, hostname: string) =>
  output.split('\n').flatMap((line) => {
    const fields = line.trim().split(/\s+/);
    const at = fields.indexOf(`${hostname}.`);
    const address = at === -1 ? undefined : fields[at + 1];

    return fields[1] === 'Add' && address && IPV4.test(address) && address !== '0.0.0.0'
      ? [address]
      : [];
  });

// avahi-resolve prints "visor-lab.local	10.0.1.20".
const avahiAddresses = (output: string, hostname: string) =>
  output.split('\n').flatMap((line) => {
    const [name, address] = line.trim().split(/\s+/);

    return name === hostname && address && IPV4.test(address) ? [address] : [];
  });

// A TXT string holds at most 255 bytes, key and `=` included.
const txtPairs = (txt: Record<string, string>) =>
  Object.entries(txt)
    .map(([key, value]) => `${key}=${value}`)
    .filter((pair) => new TextEncoder().encode(pair).length <= 255);

const advertTxt = (advert: Advert) => txtPairs({ id: advert.id, ...advert.txt });

// Text matched as itself in the POSIX extended regex pgrep takes.
const literal = (text: string) => text.replaceAll(/[.[\]()*+?{}|^$\\]/g, '\\$&');

/**
 * Stops this user's publishers whose command line matches: a backend that dies without
 * closing leaves its publishers running, still announcing it with nothing behind it. Only one
 * backend shares at a time, so any other Visor publisher of ours is stale.
 */
const stopStale = (pattern: string) => {
  const pgrep = Bun.which('pgrep', { PATH: '/usr/bin:/bin' });

  if (!pgrep) {
    logger.warning("pgrep isn't installed, so publishers a stopped backend left keep advertising.");

    return;
  }

  const found = Bun.spawnSync([pgrep, '-u', String(process.getuid?.() ?? ''), '-f', pattern], {
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
  });

  for (const pid of found.stdout.toString().split('\n').map(Number)) {
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;

    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
};

export const bonjourPublisher = (hostname: string, port: number, address: string) => ({
  command: [DNS_SD, '-P', 'Visor', HTTPS_SERVICE, 'local.', String(port), hostname, address],
  stopStale: () => stopStale(`^${DNS_SD} -P Visor `),
});

const systemTools = (): MdnsTools => ({
  platform: process.platform,
  run: runForOutput,
  which: (name) => Bun.which(name, { PATH: searchPath() }) ?? undefined,
  stopMatching: stopStale,
});

const bonjour = ({ run, stopMatching }: MdnsTools) => ({
  publishing: () => 'bonjour' as const,
  resolve: async (hostname: string) =>
    dnsSdAddresses(await run([DNS_SD, '-G', 'v4', hostname], ASK_MS), hostname),
  browse: async (): Promise<(Found | undefined)[]> => {
    const names = browsedNames(await run([DNS_SD, '-B', VISOR_SERVICE, 'local.'], ASK_MS)).slice(
      0,
      MOST,
    );

    return Promise.all(
      names.map(async (name) =>
        foundFrom(
          name,
          lookedUpPairs(await run([DNS_SD, '-L', name, VISOR_SERVICE, 'local.'], ASK_MS)),
        ),
      ),
    );
  },
  // macOS's own sharing already publishes the name's address and `_https._tcp`.
  advertCommands: (advert: Advert) => [
    [DNS_SD, '-R', advert.name, VISOR_SERVICE, 'local.', String(advert.port), ...advertTxt(advert)],
  ],
  stopStaleAdverts: () => stopMatching(`^${DNS_SD} -R .+ ${literal(VISOR_SERVICE)} local\\. `),
});

// Linux publishes with Avahi when it's installed, the services pointing at the network name.
const avahi = ({ platform, run, which, stopMatching, interfaces }: MdnsTools) => {
  // Looked up each time, so Avahi installed while Visor runs is used from then on.
  const publisher = () => (platform === 'linux' ? which('avahi-publish') : undefined);

  return {
    publishing: () => (publisher() ? ('avahi' as const) : ('none' as const)),
    resolve: async (hostname: string) => {
      const resolver = which('avahi-resolve');

      return resolver
        ? avahiAddresses(await run([resolver, '-4', '-n', hostname], AVAHI_RESOLVE_MS), hostname)
        : [];
    },
    browse: async () => {
      const browser = which('avahi-browse');

      return browser
        ? avahiFound(await run([browser, '-rpt', VISOR_SERVICE], AVAHI_BROWSE_MS))
        : [];
    },
    advertCommands: (advert: Advert) => {
      const publish = publisher();

      if (!publish) return [];

      const port = String(advert.port);
      // Read each time sharing checks its address, so a new one is advertised in its place.
      const ipv6 = ipv6Beside(advert.address, (interfaces ?? networkInterfaces)());

      return [
        [publish, '-a', '-R', advert.hostname, advert.address],
        ...(ipv6 ? [[publish, '-a', '-R', advert.hostname, ipv6]] : []),
        [publish, '-s', '-H', advert.hostname, 'Visor', HTTPS_SERVICE, port],
        [
          publish,
          '-s',
          '-H',
          advert.hostname,
          advert.name,
          VISOR_SERVICE,
          port,
          ...advertTxt(advert),
        ],
      ];
    },
    // The services by what they publish, whatever host they named, and the address record by
    // this advert's host, which a stale one would hold against the new.
    stopStaleAdverts: (advert: Advert) =>
      stopMatching(
        `^[^ ]*avahi-publish (-a -R ${literal(advert.hostname)} |-s -H [^ ]+ (Visor ${literal(HTTPS_SERVICE)} |.* ${literal(VISOR_SERVICE)} ))`,
      ),
  };
};

export const mdnsFor = (tools: MdnsTools = systemTools()) =>
  tools.platform === 'darwin' ? bonjour(tools) : avahi(tools);

export type Mdns = ReturnType<typeof mdnsFor>;
