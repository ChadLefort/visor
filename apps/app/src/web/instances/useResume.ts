import { useRouter } from '@tanstack/react-router';
import { INSTANCE_QUERY } from '@visor/shared/navigation/web-shell';
import { useEffect } from 'react';

import { useDesktopBridge } from '~/web/shared/desktop-bridge';

import { framedNavigate, inInstanceFrame, installedApp, tellFramePage } from './frame';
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
  const desktop = useDesktopBridge();

  useEffect(() => {
    const framed = inInstanceFrame();
    const installed = installedApp();

    if (!framed && !installed && !desktop?.reportPage) return;

    if (!framed && installed) startAt(router);

    const here = `${location.pathname}${location.search}`;

    if (framed) tellFramePage(here);
    else desktop?.reportPage?.(here);

    const stopRouter = router.subscribe('onResolved', ({ toLocation }) => {
      if (framed) tellFramePage(toLocation.href);
      else if (installed) rememberPage(toLocation.href);

      desktop?.reportPage?.(toLocation.href);
    });

    if (!framed) return stopRouter;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;

      const page = framedNavigate(event.data);

      if (page) void router.navigate({ href: page });
    };

    window.addEventListener('message', onMessage);

    return () => {
      stopRouter();
      window.removeEventListener('message', onMessage);
    };
  }, [router, desktop]);
};
