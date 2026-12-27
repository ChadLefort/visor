import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import { pageScreen, parseScreen } from '~/server/devices/screens';
import { serialize } from '~/server/runtime/serialize';

// oxlint-disable-next-line visor/comments -- Pi Durable ignores executionMode for the calls a script makes
/**
 * A script can start several steps at once, and two on one page would take each other's clicks.
 * Every tool that acts on a page waits its turn here, whichever way the page was named.
 */
export const inTurn = <T>(screen: string, work: () => Promise<T>) => {
  const { kind, id } = parseScreen(screen);

  return serialize(`screen:${kind === 'page' ? pageScreen(id) : screen}`, work);
};

export const pickingNewest = <T>(
  { conversationId }: Pick<ToolExecutionApi, 'conversationId'>,
  work: () => Promise<T>,
) => serialize(`newest-screen:${conversationId}`, work);
