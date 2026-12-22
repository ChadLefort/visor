import { spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { Connection } from '../backend/live';
import { AgentPickers } from '../palette/AgentPickers';
import type { ChatGroup } from '../sidebar/chat-groups';
import type { ChatLayout } from '../window/layout';
import type { ChatPlace } from './place';
import { StartComposer } from './StartComposer';
import { useNewChat } from './useNewChat';
import { START_MODELS } from './useStartAgent';
import { Welcome } from './Welcome';

const WIDTH = 104;
const RECENT = 5;

const Starting = ({ content }: { content: string }) => {
  const hex = useHex();
  const spinner = spinnerAt(useFrame());

  return (
    <box flexDirection="column" flexGrow={1} alignItems="center" justifyContent="center" gap={1}>
      <text fg={hex.text} wrapMode="word" maxWidth={WIDTH}>
        {content}
      </text>
      <text fg={hex.muted}>
        <span fg={hex.info}>{spinner}</span>
        {'  Starting the chat...'}
      </text>
    </box>
  );
};

type StartScreenProps = {
  place: ChatPlace;
  groups: readonly ChatGroup[];
  connection: Connection;
  layout: ChatLayout;
  leave: () => void;
};

export const StartScreen = ({ place, groups, connection, layout, leave }: StartScreenProps) => {
  const chat = useNewChat(place);

  if (chat.starting !== undefined) return <Starting content={chat.starting} />;

  const { agent, choose } = chat;
  const { tall } = layout;
  const width = Math.min(WIDTH, layout.columnWidth);

  const recent = ['needs-you', 'here'].flatMap((wanted) =>
    groups
      .filter(({ id }) => id === wanted)
      .map((group) => ({ ...group, items: group.items.slice(0, RECENT) })),
  );

  return (
    <box flexDirection="column" flexGrow={1} alignItems="center">
      <Welcome project={place.name} {...{ connection, recent, width, tall }} />
      <StartComposer {...{ place, chat, width, tall, leave }} hasRecent={recent.length > 0} />
      {agent && <AgentPickers current={agent} catalog={START_MODELS} onChoose={choose} />}
    </box>
  );
};
