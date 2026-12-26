/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useAgentCount } from './useAgentCount';

const Count = ({ data }: { data: Dashboard | undefined }) => {
  useAgentCount(data);

  return null;
};

const withChat = (status: 'waiting' | 'running') =>
  withSections({
    ...dashboard,
    chats: [{ ...generalTicket, kind: 'chat', key: 'chat-1', status }],
  });

test('the app hears how many agents work while the dashboard is there, and when it goes', async () => {
  const counts: (number | null)[] = [];
  const desktop = fakeDesktopBridge({ setWorking: (count) => counts.push(count) });

  await renderWebComponent(<Count data={undefined} />, { desktop });
  expect(counts).toEqual([]);

  await renderWebComponent(<Count data={withChat('running')} />, { desktop });

  const { unmount } = await renderWebComponent(<Count data={withChat('waiting')} />, { desktop });

  expect(counts).toEqual([1, 0]);
  unmount();
  expect(counts).toEqual([1, 0, null]);
});
