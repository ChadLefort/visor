import { expect, test } from 'bun:test';

import type { Site } from '@visor/shared/sites/sites';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';

import { resourceLinks } from './resources';

test("the conversation's sites list by service, a host service's localhost fallback right after", () => {
  const { ticket } = activitySnapshot('waiting', '2026-01-01T00:00:00Z');
  const owner = { key: ticket.key, label: ticket.key };

  const sites: Site[] = [
    {
      id: 'proj-1.app.example.localhost',
      title: 'Aperture',
      localUrl: 'http://proj-1.app.example.localhost/',
      running: true,
      owner: { ...owner, service: 'web-client', localhost: 'http://localhost:3001' },
    },
    {
      id: 'localhost-4000',
      title: 'Other',
      localUrl: 'http://localhost:4000/',
      running: true,
      owner: { key: 'OTHER-1', label: 'OTHER-1', service: 'web' },
    },
  ];

  expect(resourceLinks(ticket, sites)).toEqual([
    { target: 'http://proj-1.app.example.localhost/', title: 'web-client' },
    { target: 'http://localhost:3001', title: 'web-client on localhost' },
  ]);
});

test('phone URLs keep their client labels alongside other resources', () => {
  const { ticket } = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  ticket.phone = [
    { service: 'web-client', urls: ['http://10.0.1.2:3100', 'http://10.0.0.2:3100'] },
  ];

  expect(resourceLinks(ticket, [])).toEqual([
    { target: 'http://10.0.1.2:3100', title: 'web-client on phone' },
    { target: 'http://10.0.0.2:3100', title: 'web-client on phone' },
  ]);
});
