import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import type { RexHostsReach } from '~/server/rex/hosts/connections';
import { fakeSsh } from '~/server/rex/hosts/ssh.fixture';

const ATLAS = 'host:6a7c0e52-3f41-4d8e-9b1a-a71a5e7c0001';
const ATLAS_REX = '6a7c0e52-3f41-4d8e-9b1a-a71a5e7c0002';
const ENDPOINT = 'chell@atlas.aperture.example';

// oxlint-disable-next-line visor/comments
// The demo profile's runtime path is longer than a Unix socket path can be.
export const createDemoRexHosts = (root: string): RexHostsReach => {
  const directory = join(root, 'rex-hosts');

  return {
    hosts: async () => [
      { id: ATLAS, label: 'Atlas', icon: 'server.rack', endpoints: [`ssh://${ENDPOINT}`] },
    ],
    spawn: fakeSsh({ [ENDPOINT]: { rex: { hostId: ATLAS_REX } } }).spawn,
    env: {},
    directory: {
      path: async () => {
        await mkdir(directory, { recursive: true, mode: 0o700 });

        return directory;
      },
      record: async () => {},
    },
  };
};
