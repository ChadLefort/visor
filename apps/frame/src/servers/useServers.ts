import { type FrameServers, FrameServersSchema } from '@visor/shared/frame-servers';

import { useFrame } from '../data/store';

let checked: { text: string; servers: FrameServers | undefined } | undefined;

/** The servers event's text, checked once for every card that reads the same text. */
export const parseServers = (text: string | undefined) => {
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

/** Beszel's servers, once Visor has sent them and they check out. */
export const useServers = () => parseServers(useFrame('servers'));
