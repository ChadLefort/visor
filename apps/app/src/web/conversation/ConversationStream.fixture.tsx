import { skipToken, useQuery } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { ConversationSnapshotSchema } from '@visor/shared/chats/conversation';
import { splitChanges } from '@visor/shared/streams/snapshot-patch';
import type { HeldValue } from '@visor/shared/streams/snapshot-patch';

import { openEventStream } from '~/web/data/event-stream';
import { modelCatalogKey } from '~/web/data/query-keys';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import { activitySnapshot } from './activity-data.fixture';
import { Conversation } from './Conversation';

const initial = activitySnapshot('waiting', '');
const key = ['stream-fixture'];

class FixtureSource extends EventTarget {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 2;
  static current: FixtureSource;
  readyState = 1;
  constructor() {
    super();
    FixtureSource.current = this;
  }
  close() {
    this.readyState = 2;
  }
}

/**
 * Opens the conversation's event stream on a source the fixture drives, holding `client`'s
 * settings and models. `streamReply` sends the reply so far, settled or not, as the backend does,
 * and `reconnectReply` drops what the backend last sent, as a reconnect does.
 */
export const openFixtureStream = (client: QueryClient) => {
  const { EventSource } = window;

  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(modelCatalogKey(initial.ticket.key), {
    models: [initial.agent.model],
    workspace: { path: null, branch: null },
  });
  Object.assign(window, { EventSource: FixtureSource });
  client.setQueryData(key, initial);

  const close = openEventStream({
    path: '/fixture-events',
    event: 'snapshot',
    split: 'messages',
    key,
    schema: ConversationSnapshotSchema,
    client,
    setState: () => {},
  });

  let held: HeldValue | undefined;

  const send = (value: typeof initial) => {
    const update = splitChanges(held, value, 'messages', value.messages);

    held = update.held;

    if (update.data) {
      FixtureSource.current.dispatchEvent(
        new MessageEvent(update.event ?? 'snapshot', { data: update.data }),
      );
    }
  };

  send(initial);

  return {
    streamReply: (text: string, settled: boolean) =>
      send({
        ...initial,
        ticket: { ...initial.ticket, status: settled ? 'waiting' : 'running' },
        messages: settled
          ? [...initial.messages, { id: 'reply', role: 'assistant', text }]
          : initial.messages,
        partial: settled ? '' : text,
      }),
    streamThinking: (partialThinking: string) =>
      send({
        ...initial,
        ticket: { ...initial.ticket, status: 'running' },
        partial: '',
        partialThinking,
      }),
    reconnectReply: () => {
      held = undefined;
      FixtureSource.current.dispatchEvent(new Event('open'));
    },
    close: () => {
      close();
      Object.assign(window, { EventSource });
    },
  };
};

export const StreamFixture = () => {
  const { data = initial } = useQuery<typeof initial>({ queryKey: key, queryFn: skipToken });

  return <Conversation snapshot={data} />;
};
