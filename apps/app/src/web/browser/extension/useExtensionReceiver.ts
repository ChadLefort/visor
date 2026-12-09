import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@visor/shared/auth/auth';
import {
  EXTENSION_RECEIVER_POLICY,
  ExtensionAcknowledgedSchema,
  ExtensionInboxSchema,
  ExtensionReceiverSchema,
} from '@visor/shared/browser/browser-extension';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useLayoutEffect, useRef, useState } from 'react';

import type { ExtensionOwnerApp } from '~/server/browser-extension/route';
import { useAuthenticated, useSession } from '~/web/auth/queries';
import { EXTENSION_RECEIVER_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { inDesktopApp } from '~/web/shared/desktop-bridge';

import { createExtensionDraftReceiver } from './draft-receiver';
import { useExtensionPaired } from './settings/hooks';

const api = hc<ExtensionOwnerApp>('/api')['browser-extension'];

type PollReceiverOptions = {
  id: string;
  key: string | null;
  signal: AbortSignal;
  active: () => boolean;
  receive: ReturnType<typeof createExtensionDraftReceiver>;
};

const pollReceiver = async ({ id, key, signal, active, receive }: PollReceiverOptions) => {
  if (!active()) return null;

  ExtensionReceiverSchema.parse(
    await call(api.receiver.register.$post({ json: { id, key } }, { init: { signal } })),
  );

  if (!active()) return null;

  const inbox = ExtensionInboxSchema.parse(
    await call(api.receiver.poll.$post({ json: { receiverId: id } }, { init: { signal } })),
  );

  await Promise.all(
    inbox.captures.map(async (capture) => {
      const error = await receive(capture, active);

      if (!active()) return;

      ExtensionAcknowledgedSchema.parse(
        await call(
          api.receiver.ack.$post(
            { json: { receiverId: id, id: capture.id, ...(error ? { error } : {}) } },
            { init: { signal } },
          ),
        ),
      );
    }),
  );

  return null;
};

export const useExtensionReceiver = () => {
  const session = useSession();
  const client = useQueryClient();
  const [id] = useState(() => crypto.randomUUID());
  const [receive] = useState(() => createExtensionDraftReceiver());
  const lifecycle = useRef<symbol | null>(null);
  const owner = session.data?.owner?.id;
  const authenticated = useAuthenticated();
  const desktop = inDesktopApp();

  // Every window would otherwise ask the backend every couple of seconds for nothing.
  const paired = useExtensionPaired(authenticated && desktop);
  const enabled = authenticated && desktop && paired;
  const [selected] = useSelectedTicket();
  const key = selected ?? null;

  useLayoutEffect(() => {
    if (!enabled) return;

    lifecycle.current = Symbol();

    return () => {
      lifecycle.current = null;
      void call(
        api.receiver.unregister.$post({ json: { receiverId: id } }, { init: { keepalive: true } }),
      ).catch(() => {});
    };
  }, [enabled, id, owner]);

  useQuery({
    queryKey: [...EXTENSION_RECEIVER_KEY, id, owner, key],
    enabled,
    retry: false,
    refetchInterval: EXTENSION_RECEIVER_POLICY.pollMs,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: false,
    gcTime: 0,
    queryFn: ({ signal }) => {
      const generation = lifecycle.current;

      const active = () => {
        const current = client.getQueryData<Session>(SESSION_KEY);

        return Boolean(
          generation &&
          lifecycle.current === generation &&
          !signal.aborted &&
          current?.authenticated &&
          current.owner?.id === owner,
        );
      };

      return pollReceiver({ id, key, signal, active, receive });
    },
  });
};
