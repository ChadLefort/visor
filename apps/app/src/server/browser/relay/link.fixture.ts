import type { PaneOperation, PaneResponse } from '@visor/shared/browser-pane-relay';
import type { LinkView } from '@visor/shared/link';

import { createRelayedPanes } from './client';

export const CAKE = 'https://cake.example';
export const MAC = 'https://mac.example';
export const STUDIO = 'https://studio.example';

export const PARTITION = 'persist:visor-linked-0123456789abcdef-0123456789abcdef';

/** A 1 by 1 PNG, as base64. */
export const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

export const paneBrowser = (id = '0b5e8f4e-3c1a-4d2b-9f6e-7a8b9c0d1e2f') => ({
  id,
  url: 'https://example.com/',
  tabs: [{ id, url: 'https://example.com/', title: 'Example' }],
  active: id,
  partition: PARTITION,
});

export type PaneCall = { url: string; operation: PaneOperation; body: unknown };

/** Cake's relayed panes, with the Mac and the Studio linked, and every call answered by the test. */
export const relayedPanesFixture = (answer: (call: PaneCall) => unknown = () => ({})) => {
  const calls: PaneCall[] = [];
  // The signal each call came with, beside it, since most tests compare the calls whole.
  const signals: (AbortSignal | undefined)[] = [];

  const link: { view: LinkView } = {
    view: {
      linked: true,
      self: CAKE,
      master: CAKE,
      sync: { todos: false, calendar: false },
      members: [
        { name: 'Cake', url: CAKE },
        { name: 'Mac', url: MAC },
        { name: 'Studio', url: STUDIO },
      ],
    },
  };

  const panes = createRelayedPanes({
    link: () => ({
      view: () => link.view,
      paneRequest: async <O extends PaneOperation>(
        url: string,
        operation: O,
        body: unknown,
        signal?: AbortSignal,
      ) => {
        const call = { url, operation, body };

        calls.push(call);
        signals.push(signal);

        return (await answer(call)) as PaneResponse<O>;
      },
    }),
  });

  return { calls, signals, link, panes };
};
