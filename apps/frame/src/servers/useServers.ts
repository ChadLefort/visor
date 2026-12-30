import { FrameServersSchema } from '@visor/frame-shared/wire/servers';
import type { FrameServers } from '@visor/frame-shared/wire/servers';

import { parsed } from '../data/parsed';
import { useFrame } from '../data/store';

let checked: { text: string; servers: FrameServers | undefined } | undefined;

const parseServers = (text: string | undefined) => {
  if (text === undefined) return undefined;

  if (checked?.text !== text) checked = { text, servers: parsed(FrameServersSchema, text) };

  return checked.servers;
};

export const useServers = () => parseServers(useFrame('servers'));
