import { expect, test } from 'bun:test';

import { browseVisors } from '~/server/sharing/browse';
import { mdnsFor } from '~/server/sharing/mdns';

import { PEER } from './linked';
import { demoMdnsTools } from './nearby';

test.each(['darwin', 'linux'])(
  'the demo finds only GLaDOS nearby on %s, with every name free',
  async (platform) => {
    const mdns = mdnsFor({ ...demoMdnsTools, platform });

    expect(await browseVisors(mdns, 'self')).toEqual([
      {
        id: '676c61646f730001',
        name: PEER.name,
        url: PEER.url,
        icon: 'server',
        ca: '676c61646f73'.padEnd(64, '0'),
      },
    ]);
    expect(await mdns.resolve('visor-chell.local')).toEqual([]);
  },
);
