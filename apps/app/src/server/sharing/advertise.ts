import type { Advert, Mdns } from './mdns';

export const ADVERT_VERSION = '1';

type Publisher = Pick<Bun.Subprocess, 'exitCode' | 'signalCode'> & { kill: () => void };

type Spawn = (command: string[]) => Publisher;

const spawnPublisher: Spawn = (command) =>
  Bun.spawn(command, {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
  });

const alive = ({ exitCode, signalCode }: Publisher) => exitCode === null && signalCode === null;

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

      if (running?.key === key && running.publishers.every(alive)) return;

      stop();

      if (advert && commands.length) running = { key, publishers: start(advert, commands) };
    },
    close: stop,
  };
};
