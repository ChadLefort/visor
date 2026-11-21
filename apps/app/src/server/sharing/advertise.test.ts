import { expect, test } from 'bun:test';

import { advertCommands, createAdvertiser } from './advertise';

const advert = {
  id: '0123456789abcdef',
  name: 'Cake',
  hostname: 'visor-cake.local',
  address: '10.0.1.30',
  port: 3141,
  txt: { v: '1', url: 'https://visor-cake.local:3141', name: 'x'.repeat(300) },
};

test('Linux advertises the name, HTTPS and Visor itself with Avahi, when it has Avahi', () => {
  const avahi = { platform: 'linux', which: () => '/usr/bin/avahi-publish' };

  expect(advertCommands(advert, avahi)).toEqual([
    ['/usr/bin/avahi-publish', '-a', '-R', 'visor-cake.local', '10.0.1.30'],
    ['/usr/bin/avahi-publish', '-s', '-H', 'visor-cake.local', 'Visor', '_https._tcp', '3141'],
    [
      '/usr/bin/avahi-publish',
      '-s',
      '-H',
      'visor-cake.local',
      'Cake',
      '_visor._tcp',
      '3141',
      'id=0123456789abcdef',
      'v=1',
      'url=https://visor-cake.local:3141',
    ],
  ]);
  expect(advertCommands(advert, { platform: 'linux', which: () => undefined })).toEqual([]);
});

test('the advertiser replaces publishers only when what it says changes', () => {
  const spawned: string[][] = [];
  const killed: string[][] = [];

  const advertiser = createAdvertiser({ platform: 'darwin', which: () => undefined }, (command) => {
    spawned.push(command);

    return { kill: () => killed.push(command) };
  });

  advertiser.update(advert);
  advertiser.update(advert);
  expect(spawned).toHaveLength(1);

  advertiser.update({ ...advert, port: 3142 });
  expect(spawned).toHaveLength(2);
  expect(killed).toEqual([spawned[0] ?? []]);

  advertiser.update(undefined);
  expect(killed).toHaveLength(2);
});
