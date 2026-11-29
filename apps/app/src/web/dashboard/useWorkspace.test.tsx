/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { INSTANCES_EVENT } from '@visor/shared/instances';

import { InstanceSwitcher } from '~/web/instances/InstanceSwitcher';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useDashboardStream } from './useWorkspace';

const encoder = new TextEncoder();

// happy-dom in a parallel test worker takes only its own realm's ReadableStream as a body.
const BodyStream = new Response('-').body?.constructor as typeof ReadableStream;

const Sidebar = () => {
  useDashboardStream(false, { desktop: false, paneHost: undefined });

  return <InstanceSwitcher />;
};

test('a browser lists an instance that joined the group as soon as its server says so', async () => {
  const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
  const open = Promise.withResolvers<void>();
  let instances: (typeof tower)[] = [];
  let reads = 0;
  let say: (event: string) => void = () => {};

  const events = new BodyStream<Uint8Array>({
    start: (controller) => {
      say = (event) => controller.enqueue(encoder.encode(`event: ${event}\ndata: {}\n\n`));
    },
  });

  const settings = () => {
    reads += 1;

    return Response.json({
      ...settingsFixture,
      settings: { ...settingsFixture.settings, instances },
    });
  };

  await renderWebComponent(<Sidebar />, {
    handleRequest: async ({ url }) => {
      const { pathname } = new URL(url);

      if (pathname === '/api/events') {
        await open.promise;

        return new Response(events, { headers: { 'content-type': 'text/event-stream' } });
      }

      if (pathname === '/api/settings') return settings();

      if (pathname === '/api/instances/status') return Response.json({ [tower.url]: true });

      if (pathname === '/api/link/now') return Response.json([]);

      return undefined;
    },
  });

  // Settings are read once as the page opens, and again as the stream does, for anything missed.
  await waitFor(() => expect(reads).toBe(1));
  open.resolve();
  await waitFor(() => expect(reads).toBe(2));

  // Linking saves the new list in Settings, which the page reads again only once the server says.
  instances = [tower];
  say(INSTANCES_EVENT);
  await screen.findByRole('button', { name: /^Instance: .+\. Switch$/ });
  expect(reads).toBe(3);
});
