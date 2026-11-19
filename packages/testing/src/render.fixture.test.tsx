/** @vitest-environment happy-dom */
import { afterAll, expect, it } from 'bun:test';

import { renderComponent } from './render.fixture';

// A real server, so a load that slipped past the render would show up in its count.
const reached: string[] = [];

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) => {
    reached.push(new URL(request.url).pathname);

    return new Response('<!doctype html><p>Reached</p>', {
      headers: { 'content-type': 'text/html' },
    });
  },
});

afterAll(() => server.stop(true));

// happy-dom's own request, which goes past the `fetch` stub, ending with whatever answered it.
const request = (url: string) =>
  new Promise<number>((resolve) => {
    const xhr = new XMLHttpRequest();

    xhr.addEventListener('loadend', () => resolve(xhr.status));
    xhr.open('GET', url);
    xhr.send();
  });

it("keeps happy-dom's own loads and navigations off the network", async () => {
  renderComponent(<a href={new URL('/link', server.url).href}>Away</a>);

  window.open(new URL('/window', server.url).href, '_blank', 'noopener');
  document.querySelector('a')?.click();
  location.href = new URL('/page', server.url).href;

  // Answered after the window and navigations above, by the fixture rather than the server.
  expect(await request(new URL('/request', server.url).href)).toBe(404);
  expect(reached).toEqual([]);
});
