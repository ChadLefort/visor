/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { GridList } from 'react-aria-components';

import { ChatItem } from '~/web/chats/ChatItem';
import { NeedsYouCard } from '~/web/home/NeedsYouCard';
import { renderWebComponent } from '~/web/testing/render.fixture';

const asking: Ticket = {
  ...generalTicket,
  key: 'chat-asking',
  kind: 'chat',
  summary: 'Release the fix',
  status: 'waiting',
  unseenCompletion: true,
  question: 'Force push now?',
};

it('marks a chat that asked the owner as Asked you, not Finished, wherever it shows, and Home says the question', async () => {
  await renderWebComponent(
    <>
      <NeedsYouCard
        needs={[{ kind: 'item', id: asking.key, item: asking }]}
        dashboard={{ ...dashboard, chats: [asking] }}
        onDismiss={() => {}}
      />
      <GridList aria-label="Chats">
        <ChatItem chat={asking} selected={false} onSelect={() => {}} />
      </GridList>
    </>,
    { dashboard: { ...dashboard, chats: [asking] } },
  );

  expect(screen.getAllByRole('img', { name: 'Asked you' })).toHaveLength(2);
  expect(screen.getByText('Force push now?')).toBeTruthy();
  expect(screen.queryByRole('img', { name: /Finished|Completed/ })).toBeNull();
  expect(screen.queryByText('Finished')).toBeNull();
});
