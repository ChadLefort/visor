/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, within } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { ProjectPeek } from './ProjectPeek';

const PATH = '/repos/site';

const chat = (key: string, change: Partial<Ticket> = {}): Ticket => ({
  ...generalTicket,
  key,
  kind: 'chat',
  summary: `Chat ${key}`,
  status: 'waiting',
  repository: PATH,
  ...change,
});

it('marks only the chats that asked or finished', async () => {
  await renderWebComponent(<ProjectPeek path={PATH} />, {
    dashboard: {
      ...dashboard,
      projects: [{ path: PATH, name: 'site' }],
      chats: [
        chat('idle'),
        chat('asked', { question: 'Which one?' }),
        chat('finished', { unseenCompletion: true }),
      ],
    },
  });

  const marks = (name: string) =>
    within(screen.getByRole('button', { name: new RegExp(`Chat ${name}`) }))
      .queryAllByRole('img')
      .map((mark) => mark.getAttribute('aria-label'));

  expect(marks('idle')).toEqual([]);
  expect(marks('asked')).toEqual(['Asked you']);
  expect(marks('finished')).toEqual(['Finished']);
});
