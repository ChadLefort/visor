import { expect, test } from 'bun:test';

import { startPage, startTheme } from './start-page';

test('a blank tab carries its marker and lists local servers with their titles escaped', () => {
  const html = startPage(
    'tab-1',
    [
      {
        url: 'http://localhost:5173/',
        port: 5173,
        title: '<script>x</script> Store',
        owner: 'PROJ-1 · Fix it',
      },
      { url: 'http://localhost:3000/', port: 3000, title: '' },
    ],
    '',
  );

  expect(html).toContain('<title>visor:tab-1</title>');
  expect(html).toContain('&lt;script&gt;x&lt;/script&gt; Store');
  expect(html).not.toContain('<script>');
  expect(html).toContain('<code>localhost:3000</code>');
  expect(html).not.toContain('<strong>localhost:3000</strong>');
  expect(html).toContain('PROJ-1 · Fix it');
  expect(startPage('tab-1', [], '')).not.toContain('Running on this machine');
});

test('a server off localhost shows its own address', () => {
  const html = startPage(
    'tab-1',
    [{ url: 'http://proxy.visor.localhost/dashboard/', port: 80, title: 'Proxy dashboard' }],
    '',
  );

  expect(html).toContain('<strong>Proxy dashboard</strong>');
  expect(html).toContain('<code>proxy.visor.localhost</code>');
  expect(html).not.toContain('localhost:80');
});

test('a server shows its icon, or the first letter of its name without one', () => {
  const html = startPage(
    'tab-1',
    [
      {
        url: 'http://localhost:5173/',
        port: 5173,
        title: 'Store',
        icon: 'http://localhost:5173/a.svg',
      },
      { url: 'http://localhost:3000/', port: 3000, title: 'bookshop' },
    ],
    '',
  );

  expect(html).toContain('<img src="http://localhost:5173/a.svg" alt="">');
  expect(html).toContain('<span class="icon" aria-hidden="true">B</span>');
});

test('a server with no title or icon takes its letter from its name, or its port on localhost', () => {
  const html = startPage(
    'tab-1',
    [
      { url: 'http://proj-1.api.shop.localhost/', port: 80, title: '' },
      { url: 'http://localhost:3000/', port: 3000, title: '' },
    ],
    '',
  );

  expect(html).toContain('aria-hidden="true">P</span>');
  expect(html).toContain('aria-hidden="true">3</span>');
});

test('the page takes the theme on now, and only plain color values from it', () => {
  const values: Record<string, string> = {
    '--bg-solid': ' rgb(250, 250, 250)',
    '--text': '#1f2328',
    '--teal': 'red}</style><script>x</script>',
  };

  const theme = startTheme({
    colorScheme: 'light',
    getPropertyValue: (name: string) => values[name] ?? '',
  });

  expect(theme).toBe(':root{--bg-solid:rgb(250, 250, 250);--text:#1f2328;color-scheme:light}');
  expect(startPage('tab-1', [], theme)).toContain(`<style>${theme}`);
});

test('proxied servers and localhost ones sit on tabs, the proxied first', () => {
  const proxied = { url: 'http://proj-1.app.shop.localhost/', port: 80, title: 'Shop' };
  const local = { url: 'http://localhost:5173/', port: 5173, title: 'Store' };
  const html = startPage('tab-1', [local, proxied], '');

  expect(html).toContain('<input type="radio" name="group" id="proxied" checked>');
  expect(html).toContain('<label for="proxied">Proxied<span>1</span></label>');
  expect(html).toContain('<label for="local">Localhost<span>1</span></label>');
  expect(html.indexOf('<ul class="proxied">')).toBeLessThan(html.indexOf('<ul class="local">'));
  expect(html).toMatch(
    /<ul class="proxied"><li><a href="http:\/\/proj-1\.app\.shop\.localhost\/">/,
  );

  // One kind alone needs no tabs.
  expect(startPage('tab-1', [local], '')).not.toContain('<input');
  expect(startPage('tab-1', [proxied], '')).not.toContain('<input');
});
