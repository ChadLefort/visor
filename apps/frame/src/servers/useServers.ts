import { FrameServersSchema } from '@visor/shared/frame/frame-servers';
import type { FrameServers } from '@visor/shared/frame/frame-servers';

import { useFrame } from '../data/store';

let checked: { text: string; servers: FrameServers | undefined } | undefined;

const parseServers = (text: string | undefined) => {
  if (text === undefined) return undefined;

  if (checked?.text !== text) {
    let json: unknown;

    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }

    const result = FrameServersSchema.safeParse(json);

    checked = { text, servers: result.success ? result.data : undefined };
  }

  return checked.servers;
};

export const useServers = () => parseServers(useFrame('servers'));
