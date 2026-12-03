import { PRESENCE_EVERY_MS } from '@visor/shared/notifications/push';
import { hc } from 'hono/client';
import { useEffect } from 'react';

import type { PushApp } from '~/server/push/route';
import { useFramedInstance } from '~/web/instances/frame';
import { useSelectedTicket } from '~/web/router/workspace-state';

const api = hc<PushApp>('/api');

const PAGE = crypto.randomUUID();

export const usePresence = () => {
  const [key] = useSelectedTicket();
  // Behind another instance's frame, the conversation here isn't what's being looked at.
  const conversation = useFramedInstance() === null ? key : undefined;

  useEffect(() => {
    const send = (keepalive = false) => {
      const shown = document.visibilityState === 'visible';

      void api.push.presence
        .$post(
          { json: { page: PAGE, ...(shown && conversation ? { conversation } : {}) } },
          { init: { keepalive } },
        )
        // Chrome keeps a request whose answer is never read alive for as long as the page lives.
        .then((response) => response.body?.cancel())
        .catch(() => {});
    };

    const change = () => send(document.visibilityState === 'hidden');

    send();

    const timer = setInterval(send, PRESENCE_EVERY_MS);

    document.addEventListener('visibilitychange', change);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', change);
    };
  }, [conversation]);
};
