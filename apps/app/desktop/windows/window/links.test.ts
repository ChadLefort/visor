import { expect, test } from 'bun:test';

import { createLinks } from './links';

const home = { name: 'WSL: Ubuntu', url: 'http://127.0.0.1:3141' };
const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };

test('an instance linked while the window is open loads in it, and other links leave it', async () => {
  const did: string[] = [];
  let saved = [home];

  const links = createLinks({
    home: home.url,
    instances: saved,
    readInstances: async () => saved,
    changed: (instances) => did.push(`knows ${instances.map(({ name }) => name).join(' and ')}`),
    load: (url) => did.push(`load ${url}`),
    openExternal: (url) => did.push(`browser ${url}`),
  });

  await links.open(`${tower.url}/`);

  saved = [home, tower];

  await links.open('https://example.com/');
  await links.open(`${tower.url}/`);
  await links.open('javascript:alert(1)');

  expect(did).toEqual([
    `browser ${tower.url}/`,
    'knows WSL: Ubuntu and Tower',
    'browser https://example.com/',
    `load ${tower.url}/`,
  ]);
  expect(links.instances()).toEqual([home, tower]);
  expect(links.joined(`${tower.url}/chat`)).toBe(true);
  expect(links.joined(`${tower.url}/api/tickets/PROJ-1/artifacts/report`)).toBe(false);
  expect(links.joined(`${home.url}/`)).toBe(false);

  await links.refresh();
  saved = [home];
  await links.refresh();
  expect(did.at(-1)).toBe('knows WSL: Ubuntu');
  expect(did).toHaveLength(5);
});

test('a slow read of the instances never undoes a later one', async () => {
  const slow = Promise.withResolvers<(typeof home)[]>();
  const reads = [slow.promise, Promise.resolve([home, tower])];

  const links = createLinks({
    home: home.url,
    instances: [home],
    readInstances: () => reads.shift() ?? Promise.resolve([]),
    changed: () => {},
    load: () => {},
    openExternal: () => {},
  });

  const both = [links.refresh(), links.refresh()];

  slow.resolve([home]);
  await Promise.all(both);
  expect(links.instances()).toEqual([home, tower]);
});
