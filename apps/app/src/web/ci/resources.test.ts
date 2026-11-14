import { expect, test } from 'bun:test';

import { activitySnapshot } from '@/web/conversation/activity-data.fixture';

import { resourceLinks } from './resources';

test('a host service lists its localhost fallback right after its proxy URL', () => {
  const { ticket } = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  Object.assign(ticket, {
    services: [
      {
        service: 'web-client',
        origin: 'http://proj-1.app.example.localhost',
        local: 'http://localhost:3001',
      },
      { service: 'web-api', origin: 'http://proj-1.api.example.localhost' },
    ],
  });

  expect(resourceLinks(ticket)).toEqual([
    { target: 'http://proj-1.app.example.localhost', title: 'web-client' },
    { target: 'http://localhost:3001', title: 'web-client on localhost' },
    { target: 'http://proj-1.api.example.localhost', title: 'web-api' },
  ]);
});

test('phone URLs keep their client labels alongside other resources', () => {
  const { ticket } = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

  ticket.phone = [
    { service: 'web-client', urls: ['http://10.0.1.2:3100', 'http://10.0.0.2:3100'] },
  ];

  expect(resourceLinks(ticket)).toEqual([
    { target: 'http://10.0.1.2:3100', title: 'web-client on phone' },
    { target: 'http://10.0.0.2:3100', title: 'web-client on phone' },
  ]);
});
