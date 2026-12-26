import type { BrowserPick } from '@visor/shared/browser/browser-pick';
import { call, errorText } from '@visor/ui/api';
import { useEffect, useRef, useState } from 'react';

import { conversation, keyed } from '~/web/data/conversations';
import { usePaneCovered } from '~/web/panes/window/usePaneCovered';

import { addPick, PICKS_FULL, picksFull } from './picks';

type Mode = BrowserPick['kind'];

const requestPick = async (
  ticketKey: string,
  mode: Mode,
  tab: string | undefined,
  signal: AbortSignal,
) =>
  (
    await call(
      conversation['browser-pick'].$post(
        { ...keyed(ticketKey), json: { mode, ...(tab ? { tab } : {}) } },
        { init: { signal } },
      ),
    )
  ).pick;

export const usePicker = (ticketKey: string, tab?: string) => {
  const controller = useRef<AbortController>(undefined);
  const covered = usePaneCovered();
  const [mode, setMode] = useState<Mode>();
  const [error, setError] = useState<string>();

  const cancel = () => {
    const active = controller.current;

    if (!active) return;

    controller.current = undefined;
    setMode(undefined);
    active.abort();
  };

  const run = (next: Mode) => {
    if (controller.current) {
      cancel();

      return;
    }

    if (picksFull(ticketKey)) {
      setError(PICKS_FULL);

      return;
    }

    const abort = new AbortController();

    controller.current = abort;
    setMode(next);
    setError(undefined);
    void requestPick(ticketKey, next, tab, abort.signal)
      .then((pick) => {
        if (pick && !addPick(ticketKey, pick)) setError(PICKS_FULL);
      })
      .catch((error: unknown) => {
        if (!abort.signal.aborted) setError(errorText(error));
      })
      .finally(() => {
        if (controller.current === abort) {
          controller.current = undefined;
          setMode(undefined);
        }
      });
  };

  // Escape in the app cancels too; in the page, Chrome's picker handles it.
  useEffect(() => {
    if (mode !== 'element' || covered) return;

    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };

    window.addEventListener('keydown', escape);

    return () => window.removeEventListener('keydown', escape);
  }, [covered, mode]);

  useEffect(() => cancel, [ticketKey, tab]);

  return { mode, error, run };
};
