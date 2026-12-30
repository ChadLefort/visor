import { expect, it } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { resumeAppPage } from '@visor/shared/link/link';
import appPages from '@visor/shared/navigation/app-page.fixtures.json';

import { safePage } from './offline-resume';

const origin = 'https://visor.example';

it("keeps the offline page's resume check no laxer than the app's", () => {
  const offlinePage: (page: unknown) => string = runInNewContext(`(${safePage})`, {
    location: { origin },
    URL,
  });

  const kept = ['/', '/chat/local-1', '/chat/remote-2?diff=branch', '/work/PROJ-12'];

  const refused = [
    ...appPages.filter(({ kept }) => !kept).map(({ page }) => page),
    '/api/conversations',
    '/auth/login',
    '/sign-in',
    '/setup',
    '/api/auth/linked?next=/chat/local-1',
  ];

  for (const page of kept) expect([offlinePage(page), resumeAppPage(page)]).toEqual([page, page]);

  for (const page of refused) expect(offlinePage(page)).toBe('/');

  for (const page of [...kept, ...refused]) {
    if (resumeAppPage(page) === '/') expect(offlinePage(page)).toBe('/');
  }
});

it('embeds no function, whose source a compiled backend loses', () => {
  expect(safePage.match(/=>|function/g)).toEqual(['=>']);
});
