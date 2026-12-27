import { rexSessionsIn, rexWindowAt } from '~/web/rex/sessions/sessions';

import { paneWindow } from '../window/pane-window';
import type { PaneContent } from '../window/pane-window';

export const rexWindowIn = (content: PaneContent | undefined) => {
  const client = paneWindow.getState().appRouter?.options.context.queryClient;

  if (content?.kind !== 'rex' || !client) return undefined;

  const found = rexWindowAt(rexSessionsIn(client), content);

  return found && { window: found.window, recent: content.recent };
};
