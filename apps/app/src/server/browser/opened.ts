import { pageScreen } from '~/server/devices/screens';

import type { Cdp } from './cdp';
import { arrived, pages, safeUrl } from './page';
import type { Scope } from './page';

export const watchOpened = (cdp: Cdp) => {
  const opens = { any: false };

  cdp.on('Page.windowOpen', () => {
    opens.any = true;
  });

  return opens;
};

const LOOK_MS = 50;
const OPENING_MS = 2500;

const newPage = async (
  { config }: Scope,
  known: ReadonlySet<string>,
  signal: AbortSignal | undefined,
) => {
  const deadline = performance.now() + OPENING_MS;

  while (performance.now() < deadline) {
    await config.owned?.adopt?.();

    const found = (await pages(config, signal)).find(({ id }) => !known.has(id));

    if (found) return found;

    await Bun.sleep(LOOK_MS);
  }

  return undefined;
};

export const openedPage = async (
  scope: Scope,
  known: ReadonlySet<string>,
  signal: AbortSignal | undefined,
) => {
  const page = await newPage(scope, known, signal);

  if (!page) return undefined;

  const status = await arrived(scope, page.id, page.url, signal).catch(
    () => `${safeUrl(page.url)} is still loading`,
  );

  return `It opened a page of its own, ${pageScreen(page.id)}, now your newest: ${status}`;
};
