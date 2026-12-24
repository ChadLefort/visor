import { LINK_LINE_PATH } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import { followStream } from '@visor/shared/streams/follow-stream.node';
import { SSE_EVENTS } from '@visor/shared/streams/transport';

import { ownedEventStream } from '~/lib/http/response.server';
import type { OwnedEvents, StreamHooks } from '~/lib/http/response.server';

import type { LinkCaller } from './group-document';
import { holdOpen, leads, stillMember } from './trade';
import type { LinkState } from './trade';

const CHANGED = 'changed';
const SYNC = 'sync';

const PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

const BACKLOG_BYTES = 64 * 1024;

type Line = { caller: LinkCaller; events: OwnedEvents; told?: string };

export const createFollowerLines = (state: LinkState) => {
  const lines = new Map<string, Line>();

  const closeWhere = (ends: (line: Line) => boolean) => {
    for (const line of lines.values()) if (ends(line)) line.events.close();
  };

  return {
    open: (caller: LinkCaller, request: Request, hooks: Omit<StreamHooks, 'authorized'>) => {
      if (!state.config || !leads(state.config)) {
        throw new RequestError('unavailable', 'This instance doesn’t lead the group.');
      }

      return ownedEventStream(
        request,
        { ...hooks, authorized: async () => stillMember(state, caller) },
        { backlog: BACKLOG_BYTES, ping: PING },
        (events) => {
          const line: Line = { caller, events };

          lines.get(caller.url)?.events.close();
          lines.set(caller.url, line);
          events.write(PING);

          return () => {
            if (lines.get(caller.url) === line) lines.delete(caller.url);
          };
        },
      );
    },
    has: (url: string) => lines.has(url),
    changed: (url: string) => {
      const line = lines.get(url);

      line?.events.send(CHANGED, '""');

      return line !== undefined;
    },
    sync: (digest: string) => {
      for (const line of lines.values()) {
        if (line.told === digest) continue;

        line.told = digest;
        line.events.send(SYNC, '""');
      }

      if (!state.config || !leads(state.config)) closeWhere(() => true);
    },
    prune: () => closeWhere(({ caller }) => !stillMember(state, caller)),
    close: () => closeWhere(() => true),
  };
};

type Leader = {
  answers: (url: string) => Promise<boolean>;
  look: (url: string) => void;
  heardChange: (url: string) => void;
};

type Held = { url: string; open: boolean; ended: boolean; stop: () => void };

const refused = (error: unknown) =>
  error instanceof RequestError && error.code === 'invalid-request';

export const createLeaderLine = (state: LinkState, { answers, look, heardChange }: Leader) => {
  let held: Held | undefined;
  let closed = false;

  const dropped = async (line: Held, error: unknown) => {
    line.open = false;

    if (!refused(error) && (await answers(line.url))) return;

    if (line.open) return;

    line.ended = true;
    line.stop();
  };

  const hold = (url: string) => {
    const line: Held = { url, open: false, ended: false, stop: () => {} };

    held = line;
    line.stop = followStream((signal) => holdOpen(state, url, LINK_LINE_PATH, signal), {
      onOpen: () => {
        line.open = true;
        look(url);
      },
      onEvent: (event) => {
        if (event === SYNC) look(url);
        else heardChange(url);

        return true;
      },
      onDrop: (error) => void dropped(line, error),
    });
  };

  return {
    follow: () => {
      const { config } = state;
      const leader = config && !leads(config) ? config.group.master : undefined;

      if (closed || held?.url === leader) return;

      held?.stop();
      held = undefined;

      if (leader) hold(leader);
    },
    back: (url: string) => {
      if (!closed && held?.url === url && held.ended) hold(url);
    },
    close: () => {
      closed = true;
      held?.stop();
    },
  };
};
