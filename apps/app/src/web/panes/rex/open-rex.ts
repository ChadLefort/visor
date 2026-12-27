import type { QueryClient } from '@tanstack/react-query';
import { RexActionResultSchema } from '@visor/shared/rex/rex';
import { toast } from '@visor/ui/toasts/toast';

import { readRexSessions } from '~/web/rex/sessions/sessions';

import { fill } from '../stage/actions';
import { paneWindow } from '../window/pane-window';

const starting = new Set<string>();

const waiting = (pane: string) => {
  const { split } = paneWindow.getState();

  return split?.picking === pane || split?.contents[pane]?.kind === 'empty';
};

export const openRexWindow = (pane: string, session: string, window: string) =>
  fill(pane, { kind: 'rex', session, window, recent: [] });

export const openNewRexWindow = async (
  pane: string,
  client: QueryClient,
  make: () => Promise<unknown>,
) => {
  if (starting.has(pane)) return;

  starting.add(pane);

  try {
    const { focus } = RexActionResultSchema.parse(await make());
    const { sessions } = await readRexSessions(client);

    const made = sessions
      .find(({ id }) => id === focus?.session)
      ?.windows.find(({ panes }) => panes.some(({ id }) => id === focus?.block));

    if (!focus || !made) throw new Error("Rex didn't say which window it opened.");

    if (waiting(pane)) await openRexWindow(pane, focus.session, made.id);
  } catch (error) {
    toast.error("Couldn't open a window in Rex", { error });
  } finally {
    starting.delete(pane);
  }
};
