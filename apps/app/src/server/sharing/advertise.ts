import type { Advert, Mdns } from './mdns';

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

/**
 * Keeps this instance advertised as `update` last described it, replacing the publishers when
 * that changes and stopping them when there's nothing to advertise. Publishers a backend that died
 * left behind go before the first is started.
 */
export const createAdvertiser = (
  mdns: Pick<Mdns, 'advertCommands' | 'stopStaleAdverts'>,
  spawn: Spawn = spawnPublisher,
) => {
  let running: { key: string; publishers: Publisher[] } | undefined;
  let started = false;

  const stop = () => {
    for (const publisher of running?.publishers ?? []) publisher.kill();

    running = undefined;
  };

  const start = (advert: Advert, commands: string[][]) => {
    if (!started) mdns.stopStaleAdverts(advert);

    started = true;

    return commands.map(spawn);
  };

  return {
    update: (advert: Advert | undefined) => {
      const commands = advert ? mdns.advertCommands(advert) : [];
      const key = JSON.stringify(commands);

      if (running?.key === key) return;

      stop();

      if (advert && commands.length) running = { key, publishers: start(advert, commands) };
    },
    close: stop,
  };
};
