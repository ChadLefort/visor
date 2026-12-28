import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import { pageScreen, parseScreen } from '~/server/devices/screens';
import { serialize } from '~/server/runtime/serialize';

const onPage = <T>(screen: string, work: () => Promise<T>) => {
  const { kind, id } = parseScreen(screen);

  return serialize(`screen:${kind === 'page' ? pageScreen(id) : screen}`, work);
};

// oxlint-disable-next-line visor/comments -- Pi Durable ignores executionMode for the calls a script makes
/**
 * A script can start several steps at once, and two on one page would take each other's clicks.
 * Every tool that acts on a page waits its turn here, whichever way the page was named, and steps
 * that name none run in the order they were asked for.
 */
export const inTurn = <T>(
  { conversationId }: Pick<ToolExecutionApi, 'conversationId'>,
  screen: string | undefined,
  newest: () => Promise<string>,
  work: (screen: string) => Promise<T>,
) => {
  const onIt = (found: string) => onPage(found, () => work(found));

  return screen === undefined
    ? serialize(`newest-screen:${conversationId}`, async () => onIt(await newest()))
    : onIt(screen);
};
