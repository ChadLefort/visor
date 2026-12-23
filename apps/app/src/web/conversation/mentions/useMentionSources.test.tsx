/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC } from 'react';

import { linkedView } from '~/web/orchestration/instances-data.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { ConversationMentions } from './conversation-mentions';
import { useMentionSources } from './useMentionSources';

const Offered: FC<{ inVm?: boolean }> = ({ inVm }) => {
  const names = useMentionSources({ inVm }).instances.map(({ name }) => name);

  return <output>{names.join(', ')}</output>;
};

const Chat: FC<{ inVm: boolean }> = ({ inVm }) => (
  <ConversationMentions value={{ ticketKey: 'chat-1', handOffs: [], agents: [], inVm }}>
    <Offered />
  </ConversationMentions>
);

it.each([
  ['a chat here', <Chat inVm={false} />, 'Studio, Tower, GLaDOS'],
  ['a chat in a VM', <Chat inVm />, ''],
  ['a new chat here', <Offered inVm={false} />, 'Studio, Tower, GLaDOS'],
  ['a new chat in a VM', <Offered inVm />, ''],
])('%s offers the linked instances it can reach', async (_name, chat, offered) => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(['link'], linkedView);
  await renderWebComponent(chat, {
    queryClient,
    handleRequest: ({ url }) => (url.includes('remote-chats') ? Response.json([]) : undefined),
  });
  expect(screen.getByRole('status').textContent).toBe(offered);
});
