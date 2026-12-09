import { expect, it } from 'bun:test';
import { runInNewContext } from 'node:vm';

import appPages from '@visor/shared/navigation/app-page.fixtures.json';

import { resumePage } from '~/web/instances/recovery';

import { safePage } from './offline-resume';

const origin = 'https://visor.example';

it("keeps the offline page's resume check no laxer than the app's", () => {
  const offlinePage: (page: unknown) => string = runInNewContext(`(${safePage})`, {
    location: { origin },
    URL,
  });

  const kept = ['/', '/chat/local-1', '/chat/remote-2?diff=branch', '/development/PROJ-12'];

  const refused = [
    ...appPages.filter(({ kept }) => !kept).map(({ page }) => page),
    '/api/conversations',
    '/auth/login',
    '/api/auth/linked?next=/chat/local-1',
  ];

  for (const page of kept) expect([offlinePage(page), resumePage(page)]).toEqual([page, page]);

  for (const page of refused) expect(offlinePage(page)).toBe('/');

  for (const page of [...kept, ...refused]) {
    if (resumePage(page) === '/') expect(offlinePage(page)).toBe('/');
  }
});
