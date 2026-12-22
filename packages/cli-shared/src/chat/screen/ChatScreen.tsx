import { useApp } from '@visor/cli-shared/app/context';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { Dashboard } from '@visor/shared/home/dashboard';
import * as z from 'zod/mini';

import { useHasAgents } from '../backend/live';
import type { Connection } from '../backend/live';
import { ConversationScreen } from '../conversation/ConversationScreen';
import { useRun } from '../conversation/useRun';
import { leaderItems } from '../keys/leader';
import { useChatKeys } from '../keys/useChatKeys';
import { LeaderMenu } from '../palette/LeaderMenu';
import { Palette } from '../palette/Palette';
import { ThemeList } from '../palette/ThemeList';
import { chatGroups } from '../sidebar/chat-groups';
import { ChatList } from '../sidebar/ChatList';
import type { ChatPlace } from '../start/place';
import { StartScreen } from '../start/StartScreen';
import { ChatTitle } from '../window/ChatTitle';
import { SidePanel } from '../window/SidePanel';
import { useChatLayout } from '../window/useChatLayout';
import { useChat, useChatStore } from './store';
import { useSeen } from './useSeen';

type ChatScreenProps = {
  dashboard?: Dashboard;
  connection: Connection;
  place: ChatPlace;
  leave: () => void;
};

export const ChatScreen = ({ dashboard, connection, place, leave }: ChatScreenProps) => {
  const hex = useHex();
  const { chats } = useApp();
  const store = useChatStore();
  const run = useRun();
  const layout = useChatLayout();
  const key = useChat((state) => state.key);
  const overlay = useChat((state) => state.overlay);
  const choosing = useChat((state) => state.leader);

  const hasAgents = useHasAgents(key);

  const groups = chatGroups(dashboard, place);
  const waiting = groups.filter(({ id }) => id === 'needs-you');
  const here = groups.flatMap(({ items }) => items).find((item) => item.key === key);

  useSeen(here);

  const archive = () => {
    if (!key) return;

    run(async () => {
      await chats.post('/api/conversations/archive', { key, archived: true }, z.unknown());
      store.getState().newChat();
    });
  };

  const leader = leaderItems({
    store,
    layout,
    hasAgents,
    archive,
    leave,
  });

  useChatKeys({ layout, leader, leave });

  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={hex.panel}>
      <ChatTitle
        waiting={waiting[0]?.items.length ?? 0}
        project={place.name}
        branch={here?.branch ?? place.branch}
      />
      <box
        flexDirection="row"
        flexGrow={1}
        flexShrink={1}
        border={['top']}
        borderColor={hex.border}
        paddingRight={1}
      >
        <SidePanel side="left" place={layout.sidebar} width={layout.sidebarWidth}>
          <ChatList
            pane="sidebar"
            groups={groups}
            current={key}
            empty={connection.error ?? (dashboard ? 'No chats yet.' : 'Reading the chats...')}
          />
        </SidePanel>
        {key === undefined ? (
          <StartScreen {...{ place, groups, connection, layout, leave }} />
        ) : (
          <ConversationScreen key={key} chat={key} layout={layout} leave={leave} />
        )}
      </box>
      {choosing && <LeaderMenu items={leader} />}
      {overlay === 'palette' && <Palette groups={groups} commands={leader} />}
      {overlay === 'needs-you' && <Palette groups={waiting} />}
      {overlay === 'theme' && <ThemeList />}
    </box>
  );
};
