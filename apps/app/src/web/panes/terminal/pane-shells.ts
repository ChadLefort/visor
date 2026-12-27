import { queryOptions } from '@tanstack/react-query';
import type { PaneShellPlace } from '@visor/shared/terminal/terminals';
import { call } from '@visor/ui/api';
import { persistedStore } from '@visor/ui/state/persisted';
import { hc } from 'hono/client';
import * as z from 'zod/mini';

import type { TerminalsApp } from '~/server/terminals/route';
import { shellRoutes } from '~/web/terminal/api';

const PANE_SHELLS_KEY = ['pane-shells'] as const;
const shells = hc<TerminalsApp>('/api').terminals.panes;

// oxlint-disable-next-line visor/comments -- the server lists a shell only to the host that started it
const opener = persistedStore<{ host?: string }>({
  key: 'visor:panes:host',
  defaults: {},
  schema: z.object({ host: z.optional(z.uuid()) }),
});

const hostId = () => {
  const kept = opener.getState().host;

  if (kept) return kept;

  const host = crypto.randomUUID();

  opener.setState({ host });

  return host;
};

export const startShell = (place: PaneShellPlace) =>
  call(shells.$post({ json: { place, host: hostId() } }));

export const endShell = (id: string) => call(shellRoutes(id).close());

const listShells = () => call(shells.$get({ query: { host: hostId() } }));

export const paneShellsOptions = queryOptions({ queryKey: PANE_SHELLS_KEY, queryFn: listShells });

export const openShells = async () => {
  const listed = await listShells().catch(() => undefined);

  return listed && new Set(listed.shells.map(({ id }) => id));
};
