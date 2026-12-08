/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { RemoteItem } from '@visor/shared/needs-you/priority';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { LinkedRow } from './LinkedRow';
import { TicketItem } from './TicketItem';

const keySlot = () => screen.getByRole('row').querySelector('.ticket-item-top > .mono');

it("leaves a local task's key slot empty, though a screen reader still hears what it is", async () => {
  await renderWebComponent(
    <ConversationList aria-label="Tickets" selected="">
      <TicketItem ticket={generalTicket} selected={false} onSelect={() => {}} />
    </ConversationList>,
  );

  expect(keySlot()).toBeNull();
  expect(screen.getByRole('row').textContent).not.toContain('Local task');
  expect(screen.getByRole('row').textContent).not.toContain(generalTicket.key);
  expect(screen.getByRole('row').getAttribute('aria-label')).toStartWith(
    `Local task, ${generalTicket.summary}`,
  );
});

it("shows no id in the key slot of a chat on another instance that took on stages, and ends with that instance's mark", async () => {
  const item: RemoteItem = {
    key: 'chat-f8ff6bcc-1d2e-4f3a-9b8c-0123456789ab',
    summary: 'Split this into two conversations',
    status: 'running',
    updatedAt: generalTicket.updatedAt,
    instance: { url: 'https://studio.example.test', name: 'Studio' },
  };

  await renderWebComponent(
    <ConversationList aria-label="Tickets" selected="">
      <LinkedRow item={item} onSelect={() => {}} />
    </ConversationList>,
  );

  expect(keySlot()).toBeNull();
  expect(screen.getByRole('row').textContent).not.toContain('chat-');
  expect(screen.getByRole('img', { name: 'On Studio' }).textContent).toBe('S');
});

it("keeps a remote ticket's own key in the key slot", async () => {
  const item: RemoteItem = {
    key: 'TEST-1042',
    summary: 'Approve the payments provider migration plan',
    status: 'approval',
    updatedAt: generalTicket.updatedAt,
    instance: { url: 'https://studio.example.test', name: 'Studio' },
  };

  await renderWebComponent(
    <ConversationList aria-label="Tickets" selected="">
      <LinkedRow item={item} onSelect={() => {}} />
    </ConversationList>,
  );

  expect(keySlot()?.textContent).toBe('TEST-1042');
});
