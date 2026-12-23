import { useApp } from '@visor/cli-shared/app/context';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { NOTIFICATION_ITEM_PATTERN } from '@visor/shared/navigation/web-shell';
import {
  NOTICE_EVENTS,
  PRESENCE_EVERY_MS,
  PUSH_ROUTES,
  ShownNoticeSchema,
  terminalNoticesPath,
  WithdrawnSchema,
} from '@visor/shared/notifications/push';
import type { PushPresence, ShownNotice } from '@visor/shared/notifications/push';
import { useEffect, useEffectEvent, useState } from 'react';
import * as z from 'zod/mini';

import { useChat, useChatStore } from '../screen/store';
import type { InFront } from '../screen/useInFront';

const NOTICE_ITEM = new RegExp(NOTIFICATION_ITEM_PATTERN);

const chatOfPath = (path: string) => {
  const key = NOTICE_ITEM.exec(path)?.[2];

  return key && decodeURIComponent(key);
};

type PresenceOptions = InFront & { page: string; connections: number };

const usePresence = ({ page, connections, inFront, reported }: PresenceOptions) => {
  const { chats } = useApp();
  const conversation = useChat((state) => (inFront ? state.key : undefined));

  useEffect(() => {
    if (!reported || connections === 0) return;

    const say = () => {
      chats
        .post(
          `/api${PUSH_ROUTES.presence}`,
          { page, conversation } satisfies PushPresence,
          z.unknown(),
        )
        .catch(() => {});
    };

    say();

    const timer = setInterval(say, PRESENCE_EVERY_MS);

    return () => clearInterval(timer);
  }, [chats, page, connections, reported, conversation]);
};

export const useAlerts = (front: InFront) => {
  const { chats, ring } = useApp();
  const store = useChatStore();
  const [page] = useState(() => crypto.randomUUID());

  const [connections, setConnections] = useState(0);

  usePresence({ ...front, page, connections });

  const hear = useEffectEvent((notice: ShownNotice) => {
    const { key, alerts, showNotice } = store.getState();

    if (front.inFront && key !== undefined && chatOfPath(notice.path) === key) return;

    showNotice(notice);

    if (alerts && !front.inFront) ring(notice);
  });

  useEffect(
    () =>
      chats.follow(terminalNoticesPath(page), {
        onOpen: () => setConnections((count) => count + 1),
        onEvent: (event, value) => {
          if (event === NOTICE_EVENTS.notice) {
            const { data } = z.safeParse(ShownNoticeSchema, value);

            if (data) hear(data);
          }

          if (event === NOTICE_EVENTS.withdraw) {
            const { data } = z.safeParse(WithdrawnSchema, value);

            if (data) store.getState().dropNotices(data.ids);
          }

          return true;
        },
        onDrop: () => {},
      }),
    [chats, page, store],
  );
};

export const useOpenNotice = () => {
  const { chats } = useApp();
  const store = useChatStore();
  const browse = useBrowse();

  return ({ tag, path }: ShownNotice) => {
    const { dropNotices, openChat } = store.getState();
    const key = chatOfPath(path);

    dropNotices([tag]);
    chats.post(`/api${PUSH_ROUTES.dismissed}`, { ids: [tag] }, z.unknown()).catch(() => {});

    if (key) openChat(key);
    else browse(path);
  };
};
