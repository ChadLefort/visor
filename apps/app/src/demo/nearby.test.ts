import { expect, test } from 'bun:test';

import { browseVisors } from '@/server/sharing/browse';
import { mdnsFor } from '@/server/sharing/mdns';

import { PEER } from './linked';
import { demoMdnsTools, PEER_AUTHORITY } from './nearby';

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
        ca: PEER_AUTHORITY,
      },
    ]);
    expect(await mdns.resolve('visor-chell.local')).toEqual([]);
  },
);
