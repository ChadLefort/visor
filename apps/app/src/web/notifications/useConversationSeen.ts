import { useQueryClient } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { applyCompletionView } from '@visor/shared/home/completion-views';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { useEffect, useRef } from 'react';

import type { NoticesApp } from '~/server/notices/route';
import { updateDashboard } from '~/web/data/update-dashboard';
import { usePaneCovered } from '~/web/panes/window/usePaneCovered';

const api = hc<NoticesApp>('/api');

// A framed instance doesn't hold focus until it's clicked, and the app around it can't be asked.
const focused = () => window.parent !== window || document.hasFocus();

const visible = (panel: HTMLElement) => {
  if (
    document.visibilityState !== 'visible' ||
    !focused() ||
    !panel.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  ) {
    return false;
  }

  const bounds = panel.getBoundingClientRect();

  return (
    bounds.width > 0 &&
    bounds.height > 0 &&
    bounds.bottom > 0 &&
    bounds.right > 0 &&
    bounds.top < innerHeight &&
    bounds.left < innerWidth
  );
};

const observePaintedPanel = (run: HTMLElement, acknowledge: () => void) => {
  let frame = 0;

  // Wait for a painted conversation; focus or visibility can change before that frame.
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(acknowledge);
    });
  };

  const resize = new ResizeObserver(schedule);
  const intersection = new IntersectionObserver(schedule);
  // The conversation can replace its skeleton, and fades in, after the run is on screen.
  const mutation = new MutationObserver(schedule);

  resize.observe(run);
  intersection.observe(run);
  mutation.observe(run, { childList: true, subtree: true });
  run.addEventListener('animationend', schedule);
  window.addEventListener('focus', schedule);
  document.addEventListener('visibilitychange', schedule);
  schedule();

  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    intersection.disconnect();
    mutation.disconnect();
    run.removeEventListener('animationend', schedule);
    window.removeEventListener('focus', schedule);
    document.removeEventListener('visibilitychange', schedule);
  };
};

export const useConversationSeen = (snapshot: Pick<ConversationSnapshot, 'ticket'> | undefined) => {
  const client = useQueryClient();
  const root = useRef<HTMLElement>(null);
  const acknowledged = useRef(new Set<string>());
  const covered = usePaneCovered();
  const key = snapshot?.ticket.key;
  const completion = snapshot?.ticket.completion?.id;

  useEffect(() => {
    if (covered || !key || !completion || acknowledged.current.has(completion)) return;

    let pending = false;
    let disposed = false;
    const run = root.current;

    if (!run) return;

    const acknowledge = () => {
      const panel = run.querySelector<HTMLElement>(
        '[data-conversation-panel]:not([data-conversation-skeleton])',
      );

      if (
        disposed ||
        pending ||
        acknowledged.current.has(completion) ||
        !panel ||
        !visible(panel)
      ) {
        return;
      }

      pending = true;
      void call(api.conversations.seen.$post({ json: { key, completion } }))
        .then((view) => {
          if (!view.viewed) return;

          acknowledged.current.add(completion);
          updateDashboard(client, (dashboard) => applyCompletionView(dashboard, view));
        })
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    };

    const stop = observePaintedPanel(run, acknowledge);

    return () => {
      disposed = true;
      stop();
    };
  }, [client, covered, key, completion]);

  return root;
};
