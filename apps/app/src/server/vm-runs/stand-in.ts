import { stableKey } from '~/server/chats/chat-key';
import type { StartedBy } from '~/server/vm-visors/shown-here';

import { carriedAs } from './carried';
import type { Caller, StartRun } from './passed';

const OUTSIDE = 'the Visor outside this VM';

const STEM = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/;

export const standInFor = (vm: string, caller: Caller, origin: string) => {
  const id = stableKey('outside', [vm, caller.url, origin]);

  return { origin: id, caller: { url: `https://${id}.invalid`, name: OUTSIDE } };
};

export const hiddenStart = (request: StartRun, origin: string): StartRun => {
  const stem = request.stem ?? request.origin;

  return {
    ...request,
    origin,
    summary: 'a larger piece of work',
    path: '/',
    ...(request.carry ? { carry: { branch: carriedAs(request), from: request.carry.from } } : {}),
    ...(STEM.test(stem) ? { stem } : {}),
  };
};

export const startedBy = (
  caller: Caller,
  { origin, summary, stem, path }: StartRun,
): StartedBy => ({
  origin: 'agent',
  runOf: {
    key: origin,
    summary,
    ...(stem ? { stem } : {}),
    ...(caller.url ? { instance: { url: caller.url, name: caller.name, path } } : {}),
  },
});
