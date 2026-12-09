// In a real browser: the shift group holds a page's data, then follows each part to where it lands.
import { expect, test } from '@playwright/test';

import { closeBrowser } from './browser';
import { measurePages, partsOutOfPlace } from './shift';
import type { ShiftPage, Size, Visit } from './shift-pages';

const LAPTOP: Size = { name: 'laptop', width: 800, height: 600, phone: false };

const serving = (page: string) => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/dashboard') return Response.json({ chats: [] });

      if (pathname === '/api/data') return Response.json({ rows: 3 });

      return new Response(page, { headers: { 'content-type': 'text/html' } });
    },
  });

  return {
    origin: server.url.origin,
    [Symbol.asyncDispose]: () => server.stop(true),
  };
};

const page = (boneHeight: number) => `<!doctype html>
<body style="margin: 0">
  <div class="app-shell">
    <ul id="list" aria-busy="true"><li class="bone" style="display: block; height: ${boneHeight}px"></li></ul>
    <footer id="footer" style="height: 40px">Footer</footer>
  </div>
  <script>
    fetch('/api/data').then((response) => response.json()).then(({ rows }) => {
      const list = document.getElementById('list');
      list.removeAttribute('aria-busy');
      list.innerHTML = Array.from({ length: rows }, () => '<li class="row" style="height: 60px">Row</li>').join('');
    });
  </script>
</body>`;

const rememberingPage = `<!doctype html>
<body style="margin: 0">
  <div class="app-shell">
    <ul id="list" aria-busy="true"></ul>
    <footer id="footer" style="height: 40px">Footer</footer>
  </div>
  <script>
    const list = document.getElementById('list');
    const remembered = Number(localStorage.getItem('rows') ?? 1);
    list.innerHTML = Array.from({ length: remembered }, () => '<li class="bone" style="display: block; height: 60px"></li>').join('');
    fetch('/api/data').then((response) => response.json()).then(({ rows }) => {
      localStorage.setItem('rows', String(rows));
      list.removeAttribute('aria-busy');
      list.innerHTML = Array.from({ length: rows }, () => '<li class="row" style="height: 60px">Row</li>').join('');
    });
  </script>
</body>`;

const listPage: ShiftPage = {
  name: 'list',
  path: '/',
  parts: {
    list: '#list',
    footer: '#footer',
    'row 1': { loading: '.bone', loaded: '.row' },
  },
  rows: { loading: '.bone', loaded: '.row' },
  budget: {
    first: { wide: 0, laptop: 0, phone: 0 },
    return: { wide: 0, laptop: 0, phone: 0 },
  },
};

const measure = async (origin: string, visits: Visit[]) => {
  const { results, missing } = await measurePages(origin, {
    pages: [listPage],
    sizes: [LAPTOP],
    visits,
  });

  expect(missing).toEqual([]);

  return results;
};

test.afterAll(closeBrowser);

test('records the skeleton, then the content that replaced it, and the shift between', async () => {
  await using server = serving(page(20));

  const [result] = await measure(server.origin, ['first']);

  expect(result.loading.bones).toBeGreaterThan(0);
  expect(result.loaded.bones).toBe(0);
  expect([result.loading.rows, result.loaded.rows]).toEqual([1, 3]);
  expect(result.loaded.boxes.footer?.top).toBe((result.loading.boxes.footer?.top ?? 0) + 160);
  expect(result.loaded.boxes['row 1']?.height).toBe(60);
  expect(partsOutOfPlace(result)).toEqual(['list', 'footer', 'row 1']);
  expect(result.whileLoading).toBe(0);
  expect(result.total).toBeCloseTo(0.027, 3);
  expect(result.shifts.flatMap(({ sources }) => sources)).toContain('footer');
});

test('finds nothing out of place when the skeleton holds the content’s room', async () => {
  await using server = serving(page(180));

  const [result] = await measure(server.origin, ['first']);

  expect(partsOutOfPlace(result)).toEqual(['row 1']);
  expect(result.loaded.boxes.footer).toEqual(result.loading.boxes.footer);
  expect(result.total).toBe(0);
});

test('a return visit finds what the first one remembered, and a first visit never does', async () => {
  await using server = serving(rememberingPage);

  const [first, back] = await measure(server.origin, ['first', 'return']);

  expect([first.loading.rows, first.loaded.rows]).toEqual([1, 3]);
  expect(partsOutOfPlace(first)).toContain('footer');
  expect(back.loading.bones).toBeGreaterThan(0);
  expect([back.loading.rows, back.loaded.rows]).toEqual([3, 3]);
  expect(back.loaded.boxes.footer).toEqual(back.loading.boxes.footer);
  expect(back.visit).toBe('return');
});
