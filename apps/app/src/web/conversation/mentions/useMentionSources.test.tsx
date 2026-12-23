/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { OWN_MACHINE } from '@visor/shared/link/vm-address';
import { testQueryClient } from '@visor/testing/render.fixture';
import type { FC } from 'react';

import { linkedView } from '~/web/orchestration/instances-data.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { ConversationMentions } from './conversation-mentions';
import { useMentionSources } from './useMentionSources';

const VM = '/work/site';
const PLACES = [{ url: OWN_MACHINE, name: 'MacBook' }];

const Offered: FC<{ vm?: string }> = ({ vm }) => {
  const names = useMentionSources({ vm }).instances.map(({ name }) => name);

  return <output>{names.join(', ')}</output>;
};

const Chat: FC<{ vm?: string }> = ({ vm }) => (
  <ConversationMentions value={{ ticketKey: 'chat-1', handOffs: [], agents: [], vm }}>
    <Offered />
  </ConversationMentions>
);

it.each([
  ['a chat here', <Chat />, 'Studio, Tower, GLaDOS', undefined],
  ['a chat in a VM', <Chat vm={VM} />, '', undefined],
  ['a new chat here', <Offered />, 'Studio, Tower, GLaDOS', undefined],
  ['a new chat in a VM', <Offered vm={VM} />, '', undefined],
  ['a chat in a VM that may use them', <Chat vm={VM} />, 'MacBook', { [VM]: PLACES }],
  ['a new chat in a VM that may use them', <Offered vm={VM} />, 'MacBook', { [VM]: PLACES }],
])('%s offers the linked instances it can reach', async (_name, chat, offered, forVms) => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(['link'], { ...linkedView, forVms });
  await renderWebComponent(chat, {
    queryClient,
    handleRequest: ({ url }) => (url.includes('remote-chats') ? Response.json([]) : undefined),
  });
  expect(screen.getByRole('status').textContent).toBe(offered);
});
