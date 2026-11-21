import { HTTPS_SERVICE, VISOR_SERVICE } from '@visor/shared/network-names';

import type { MdnsTools } from './mdns';

/** What this instance tells the network about itself, besides its name's address. */
export type Advert = {
  /** Its own id, which tells it apart from the rest whatever they're called. */
  id: string;
  /** The service name others list, the instance's name, which Bonjour may number if taken. */
  name: string;
  hostname: string;
  address: string;
  port: number;
  txt: Record<string, string>;
};

/** The TXT keys every Visor advertises, at this version of the protocol. */
export const ADVERT_VERSION = '1';

type Publisher = { kill: () => void };

type Spawn = (command: string[]) => Publisher;

const spawnPublisher: Spawn = (command) =>
  Bun.spawn(command, {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
  });

// A TXT string holds at most 255 bytes, key and `=` included.
const txtPairs = (txt: Record<string, string>) =>
  Object.entries(txt)
    .map(([key, value]) => `${key}=${value}`)
    .filter((pair) => new TextEncoder().encode(pair).length <= 255);

/**
 * The commands that advertise this instance. macOS's own sharing already publishes the name's
 * address and `_https._tcp`, so Bonjour only adds `_visor._tcp`; on Linux, Avahi publishes all
 * three, the services pointing at the network name.
 */
export const advertCommands = (advert: Advert, tools: Pick<MdnsTools, 'platform' | 'which'>) => {
  const port = String(advert.port);
  const txt = txtPairs({ id: advert.id, ...advert.txt });

  if (tools.platform === 'darwin')
    return [['/usr/bin/dns-sd', '-R', advert.name, VISOR_SERVICE, 'local.', port, ...txt]];

  const avahi = tools.platform === 'linux' ? tools.which('avahi-publish') : undefined;

  if (!avahi) return [];

  return [
    [avahi, '-a', '-R', advert.hostname, advert.address],
    [avahi, '-s', '-H', advert.hostname, 'Visor', HTTPS_SERVICE, port],
    [avahi, '-s', '-H', advert.hostname, advert.name, VISOR_SERVICE, port, ...txt],
  ];
};

/**
 * Keeps this instance advertised as `update` last described it, replacing the publishers when
 * that changes and stopping them when there's nothing to advertise.
 */
export const createAdvertiser = (
  tools: Pick<MdnsTools, 'platform' | 'which'>,
  spawn: Spawn = spawnPublisher,
) => {
  let running: { key: string; publishers: Publisher[] } | undefined;

  const stop = () => {
    for (const publisher of running?.publishers ?? []) publisher.kill();

    running = undefined;
  };

  return {
    update: (advert: Advert | undefined) => {
      const commands = advert ? advertCommands(advert, tools) : [];
      const key = JSON.stringify(commands);

      if (running?.key === key) return;

      stop();

      if (commands.length) running = { key, publishers: commands.map(spawn) };
    },
    close: stop,
  };
};
