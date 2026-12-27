import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { appPage } from './page';

const tokens = { home: 'home-token', switching: 'switching-token' };

test('the distro’s own page controls the app under the distro’s name, beside its linked instances', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-page-'));
  const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };

  try {
    await Bun.write(
      join(profile, 'local.json'),
      JSON.stringify({ version: 1, settings: { instances: [tower] } }),
    );

    const page = await appPage(
      {
        kind: 'wsl',
        offersNetwork: true,
        visor: {
          distro: 'Ubuntu-24.04',
          origin: 'http://127.0.0.1:3141',
          claimSession: async () => ({ claim: 'once' }),
          profile,
          ended: Promise.resolve(),
          stop: async () => {},
        },
      },
      tokens,
    );

    expect(page.title).toBe('Visor - WSL: Ubuntu-24.04');
    expect(page.instances).toEqual([
      { name: 'WSL: Ubuntu-24.04', url: 'http://127.0.0.1:3141', icon: 'ubuntu' },
      tower,
    ]);
    expect(page.preload).toContain(tokens.home);

    const windowAt = (origin: string) => {
      const window: Record<string, unknown> = { __electrobunSendToHost: () => {} };

      window.top = window;
      runInNewContext(page.preload, {
        window,
        crypto,
        URL,
        setTimeout: () => 0,
        location: { origin, href: `${origin}/` },
        self: { origin },
      });

      return window;
    };

    const home = windowAt(page.home);
    const linked = windowAt(tower.url);

    expect(home.visorEditor).toMatchObject({ origins: [page.home] });
    expect(home.visorDesktop).toHaveProperty('connectNetwork');
    expect(linked.visorEditor).toBeUndefined();
    expect(linked.visorDesktop).not.toHaveProperty('connectNetwork');
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test('a Visor on another computer never gets the token that controls this app', async () => {
  const page = await appPage({ kind: 'visor', url: 'https://studio:3142' }, tokens);

  expect(page.url).toBe('https://studio:3142/');
  expect(page.preload).toContain(tokens.switching);
  expect(page.preload).not.toContain(tokens.home);
});
