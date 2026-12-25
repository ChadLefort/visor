import type { Command } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { ThemeList } from '@visor/cli-shared/theme/ThemeList';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { Notices } from '../alerts/Notices';
import { useAlerts, useOpenNotice } from '../alerts/useAlerts';
import { useLiveNeeds } from '../backend/live';
import type { Connection } from '../backend/live';
import { BulkActions } from '../bulk-actions/BulkActions';
import { ChatActions } from '../chat-actions/ChatActions';
import { useArchive } from '../chat-actions/useArchive';
import { ConversationScreen } from '../conversation/ConversationScreen';
import { leaderItems } from '../keys/leader';
import { useChatKeys } from '../keys/useChatKeys';
import { ArchivedChats } from '../palette/ArchivedChats';
import { LeaderMenu } from '../palette/LeaderMenu';
import { NeedsPicker, Palette } from '../palette/Palette';
import { LoginPicker } from '../pickers/LoginPicker';
import type { ChatLayout } from '../screen/layout';
import { useChat, useChatStore } from '../screen/store';
import { useInFront } from '../screen/useInFront';
import { useSeen } from '../screen/useSeen';
import { chatGroups, groupChats } from '../sidebar/chat-groups';
import type { ChatGroup } from '../sidebar/chat-groups';
import { ChatList } from '../sidebar/ChatList';
import { NeedActions } from '../sidebar/NeedActions';
import type { ChatPlace } from '../sidebar/place';
import { useOpenActions } from '../sidebar/useOpenActions';
import { StartScreen } from '../start/StartScreen';
import { useStartAgent } from '../start/useStartAgent';
import { ChatTitle } from '../window/ChatTitle';
import { SidePanel } from '../window/SidePanel';
import { useChatLayout } from '../window/useChatLayout';
import { WorkPicker } from '../work/WorkPicker';
import { useLists } from './useLists';
import { ViewPage } from './ViewPage';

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
  const alerts = useChat((state) => state.alerts);
  const notice = useChat((state) => state.notices.at(-1));
  const openNotice = useOpenNotice();
  const openActions = useOpenActions();

  return leaderItems({
    store,
    layout,
    lists,
    archive,
    openActions: () => openActions(),
    alerts,
    openNotice: notice && (() => openNotice(notice)),
    hasAgent: key !== undefined || agent !== undefined,
    leave,
  });
};

type OverlaysProps = { groups: readonly ChatGroup[]; commands: readonly Command[] };

const Overlays = ({ groups, commands }: OverlaysProps) => {
  const overlay = useChat((state) => state.overlay);
  const open = useChat((state) => state.open);
  const page = useChat((state) => state.page);

  return (
    <>
      {(overlay === 'palette' || overlay === 'search') && (
        <Palette groups={groups} commands={commands} searching={overlay === 'search'} />
      )}
      {overlay === 'needs-you' && <NeedsPicker groups={groups} />}
      {overlay === 'need-actions' && <NeedActions groups={groups} />}
      {overlay === 'archived' && <ArchivedChats />}
      {overlay === 'theme' && <ThemeList />}
      {overlay === 'login' && <LoginPicker onLeave={() => open()} />}
      <ChatActions groups={groups} />
      <BulkActions />
      {overlay === 'work' && <WorkPicker />}
      {overlay === 'page' && page && <ViewPage view={page.view} />}
    </>
  );
};

const useAttention = (chat: Ticket | undefined) => {
  const front = useInFront();
  const act = useSeen(chat, front);

  useAlerts(front);

  return { front, act };
};

export const ChatScreen = ({ dashboard, connection, place, leave }: ChatScreenProps) => {
  const hex = useHex();
  const layout = useChatLayout();
  const key = useChat((state) => state.key);
  const choosing = useChat((state) => state.leader);

  const groups = chatGroups(dashboard, place, useLiveNeeds());
  const waiting = groups.find(({ id }) => id === 'needs-you');
  const here = groupChats(groups).find((item) => item.key === key);

  const { front, act } = useAttention(here);

  const leader = useLeaderItems(layout, leave);

  useChatKeys({ layout, leader, leave });

  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      backgroundColor={hex.panel}
      onMouseDown={act}
      onMouseScroll={act}
    >
      <ChatTitle
        waiting={waiting?.rows.length ?? 0}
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
            groups={groups}
            current={key}
            empty={connection.error ?? (dashboard ? 'No chats yet.' : 'Reading the chats...')}
          />
        </SidePanel>
        {key === undefined ? (
          <StartScreen {...{ place, connection, layout, leave }} />
        ) : (
          <ConversationScreen key={key} chat={key} layout={layout} leave={leave} />
        )}
      </box>
      {choosing && <LeaderMenu items={leader} />}
      <Overlays groups={groups} commands={leader} />
      <Notices inFront={front.inFront} onOpen={useOpenNotice()} />
    </box>
  );
};
