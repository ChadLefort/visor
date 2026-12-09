import { useRouter } from '@tanstack/react-router';
import { INSTANCE_QUERY } from '@visor/shared/navigation/web-shell';
import { useEffect } from 'react';

import { inInstanceFrame, installedApp, tellFramePage } from './frame';
import { openedAtHome, readResume, rememberPage } from './recovery';

// Opened at home, the app goes back to its last page. Opened at a page, like a chat from a notice,
// it keeps that one, since a first load brings no route change.
const startAt = (router: ReturnType<typeof useRouter>) => {
  const here = `${location.pathname}${location.search}`;
  const { page } = readResume();

  if (openedAtHome()) {
    if (page && page !== here) void router.navigate({ href: page, replace: true });

    return;
  }

  // oxlint-disable-next-line visor/comments -- notifications open the app with this query param
  // A notice opens the app with this, which it acts on and then takes out of the address.
  if (!new URLSearchParams(location.search).has(INSTANCE_QUERY)) rememberPage(here);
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
