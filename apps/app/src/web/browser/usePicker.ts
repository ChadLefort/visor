import type { BrowserPick } from '@visor/shared/browser-pick';
import { call, errorText } from '@visor/ui/api';
import { useEffect, useRef, useState } from 'react';

import { conversation, keyed } from '~/web/data/conversations';

import { addPick } from './picks';

type Mode = BrowserPick['kind'];

const requestPick = async (ticketKey: string, mode: Mode, signal: AbortSignal) =>
  (
    await call(
      conversation['browser-pick'].$post(
        { ...keyed(ticketKey), json: { mode } },
        { init: { signal } },
      ),
    )
  ).pick;

/**
 * Picks an element in the pane, or captures the page, into the composer. Pressing the button
 * again, or Escape, cancels a pick that's waiting for a click.
 */
export const usePicker = (ticketKey: string) => {
  const controller = useRef<AbortController>(undefined);
  const [mode, setMode] = useState<Mode>();
  const [error, setError] = useState<string>();

  const cancel = () => controller.current?.abort();

  const run = (next: Mode) => {
    if (controller.current) {
      cancel();

      return;
    }

    const abort = new AbortController();

    controller.current = abort;
    setMode(next);
    setError(undefined);
    void requestPick(ticketKey, next, abort.signal)
      .then((pick) => {
        if (pick) addPick(ticketKey, pick);
      })
      .catch((failure: unknown) => {
        if (!abort.signal.aborted) setError(errorText(failure));
      })
      .finally(() => {
        controller.current = undefined;
        setMode(undefined);
      });
  };

  // Escape in the app cancels too; in the page, Chrome's picker handles it.
  useEffect(() => {
    if (mode !== 'element') return;

    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') controller.current?.abort();
    };

    window.addEventListener('keydown', escape);

    return () => window.removeEventListener('keydown', escape);
  }, [mode]);

  useEffect(() => () => controller.current?.abort(), []);

  return { mode, error, run };
};
