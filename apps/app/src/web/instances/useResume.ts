import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

import { inInstanceFrame, installedApp, tellFramePage } from './frame';
import { openedAtHome, readResume, rememberPage } from './recovery';

// A notice opens the app with these, which it acts on and then takes out of the address.
const LAUNCH_PARAMS = ['instance', 'open'];

// Opened at home, the app goes back to its last page. Opened at a page, like a chat from a notice,
// it keeps that one, since a first load brings no route change.
const startAt = (router: ReturnType<typeof useRouter>) => {
  const here = `${location.pathname}${location.search}`;
  const { page } = readResume();

  if (openedAtHome()) {
    if (page && page !== here) void router.navigate({ href: page, replace: true });

    return;
  }

  const search = new URLSearchParams(location.search);

  if (!LAUNCH_PARAMS.some((name) => search.has(name))) rememberPage(here);
};

/**
 * The installed app keeps track of its page and opens there again. Framed by another instance's
 * app, this one tells that app instead, which keeps it with the instance.
 */
export const useResume = () => {
  const router = useRouter();

  useEffect(() => {
    const framed = inInstanceFrame();

    if (!framed && !installedApp()) return;

    if (!framed) startAt(router);

    return router.subscribe('onResolved', ({ toLocation }) =>
      framed ? tellFramePage(toLocation.href) : rememberPage(toLocation.href),
    );
  }, [router]);
};
