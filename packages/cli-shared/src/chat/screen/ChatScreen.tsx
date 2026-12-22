import { useHex } from '@visor/cli-shared/theme/colors';
import type { Dashboard } from '@visor/shared/home/dashboard';

import type { Connection } from '../backend/live';
import { ChatActions } from '../chat-actions/ChatActions';
import { ConversationScreen } from '../conversation/ConversationScreen';
import { leaderItems } from '../keys/leader';
import { useChatKeys } from '../keys/useChatKeys';
import { ArchivedChats } from '../palette/ArchivedChats';
import { LeaderMenu } from '../palette/LeaderMenu';
import { NeedsYou, Palette } from '../palette/Palette';
import { ThemeList } from '../palette/ThemeList';
import { chatGroups, groupChats } from '../sidebar/chat-groups';
import { ChatList } from '../sidebar/ChatList';
import type { ChatPlace } from '../start/place';
import { StartScreen } from '../start/StartScreen';
import { useStartAgent } from '../start/useStartAgent';
import { ChatTitle } from '../window/ChatTitle';
import type { ChatLayout } from '../window/layout';
import { SidePanel } from '../window/SidePanel';
import { useChatLayout } from '../window/useChatLayout';
import { WorkPicker } from '../work/WorkPicker';
import { useChat, useChatStore } from './store';
import { useArchive } from './useArchive';
import { useLists } from './useLists';
import { useSeen } from './useSeen';

type ChatScreenProps = {
  dashboard?: Dashboard;
  connection: Connection;
  place: ChatPlace;
  leave: () => void;
};

const useLeaderItems = (layout: ChatLayout, leave: () => void) => {
  const store = useChatStore();
  const key = useChat((state) => state.key);
  const lists = useLists(key);
  const archive = useArchive(key);
  const { agent } = useStartAgent(key === undefined);

  return leaderItems({
    store,
    layout,
    lists,
    archive,
    hasAgent: key !== undefined || agent !== undefined,
    leave,
  });
};

export const ChatScreen = ({ dashboard, connection, place, leave }: ChatScreenProps) => {
  const hex = useHex();
  const layout = useChatLayout();
  const key = useChat((state) => state.key);
  const overlay = useChat((state) => state.overlay);
  const choosing = useChat((state) => state.leader);

  const groups = chatGroups(dashboard, place);
  const waiting = groups.filter(({ id }) => id === 'needs-you');
  const here = groupChats(groups).find((item) => item.key === key);

  useSeen(here);

  const leader = useLeaderItems(layout, leave);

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
      {overlay === 'needs-you' && <NeedsYou groups={waiting} />}
      {overlay === 'archived' && <ArchivedChats />}
      {overlay === 'theme' && <ThemeList />}
      <ChatActions />
      {overlay === 'work' && <WorkPicker />}
    </box>
  );
};
