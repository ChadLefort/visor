import { describe, expect, it } from 'bun:test';

import { dashboard } from '@visor/shared/home/dashboard.fixture';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';

import { unseenChats } from './unseen-chats';

const chat = (key: string, extra: object = {}) => ({
  ...activitySnapshot('waiting', '2026-01-01T00:00:00Z').ticket,
  kind: 'chat' as const,
  key,
  summary: key,
  ...extra,
});

describe('unseenChats', () => {
  it('counts the other chats with news, leaving out this one and archived ones', () => {
    const chats = [
      chat('here', { unseenCompletion: true }),
      chat('finished', { unseenCompletion: true }),
      chat('also', { unseenCompletion: true }),
      chat('seen'),
      chat('archived', { unseenCompletion: true, archivedAt: '2026-01-01T00:00:00Z' }),
    ];

    expect(unseenChats({ ...dashboard, chats }, 'here')).toBe(2);
  });

  it('counts none without a dashboard or chats', () => {
    expect(unseenChats(undefined, 'here')).toBe(0);
    expect(unseenChats({ ...dashboard, chats: undefined }, 'here')).toBe(0);
  });
});
