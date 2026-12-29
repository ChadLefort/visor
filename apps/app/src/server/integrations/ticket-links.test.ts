import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';

import { createTicketLinks } from './ticket-links';

test('a ticket in a VM links only the pull requests Visor opened for it', async () => {
  const first = 'https://github.com/example/site/pull/4';
  const second = 'https://github.com/example/site/pull/5';
  const shown = { url: 'https://github.com/example/other/pull/9' };

  const links = createTicketLinks({
    vmVisors: () => ({
      tickets: {
        grantOf: async () => ({
          vm: '/work/site',
          project: '/work/site',
          mode: 'auto',
          branches: [
            { name: 'PROJ-7', tip: 'a'.repeat(40), pull: first },
            { name: 'PROJ-7-next', tip: 'b'.repeat(40), pull: second },
          ],
        }),
      },
      chatInVm: async () => ({ pullRequest: { number: 4, url: shown.url } }),
    }),
    harness: { snapshot: async () => undefined },
    resolveOwner: () => Promise.reject(new Error('No ticket here.')),
    readJiraSite: async () => 'https://jira.example.com',
  });

  expect(await links('PROJ-7', BACKGROUND_CONTEXT)).toMatchObject({
    github: { state: 'available', url: second },
    jira: { state: 'available', url: 'https://jira.example.com/browse/PROJ-7' },
  });

  shown.url = first;
  expect((await links('PROJ-7', BACKGROUND_CONTEXT)).github).toEqual({
    state: 'available',
    url: first,
  });
});
