import { spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { Connection } from '../backend/live';
import { editHints } from '../conversation/conversation-hints';
import { Editing } from '../conversation/Editing';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { Hints } from '../window/Hints';
import type { ChatLayout } from '../window/layout';
import { useTodoEditor } from '../work/useTodoEditor';
import type { ChatPlace } from './place';
import { StartComposer } from './StartComposer';
import { StartPickers } from './StartPickers';
import { useNewChat } from './useNewChat';
import { Welcome } from './Welcome';
import { whereName } from './where';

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

const StartEditing = ({ layout, width }: { layout: ChatLayout; width: number }) => {
  const store = useChatStore();
  const editing = useChat((state) => state.editing);
  const editorFor = useTodoEditor();

  usePaneKeys('conversation', (event) => {
    if (keyName(event) !== 'ctrl+c') return false;

    store.getState().edit();

    return true;
  });

  return (
    <box flexDirection="column" flexShrink={0} width={width}>
      <Editing editor={editorFor(editing)} layout={{ ...layout, columnWidth: width }} />
      <Hints hints={editHints(store.getState())} width={width} />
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
  const editing = useChat((state) => state.editing !== undefined);

  if (chat.starting !== undefined) return <Starting content={chat.starting} />;

  const { tall } = layout;
  const width = Math.min(WIDTH, layout.columnWidth);

  const recent = ['needs-you', 'here'].flatMap((wanted) =>
    groups
      .filter(({ id }) => id === wanted)
      .map((group) => ({ ...group, items: group.items.slice(0, RECENT) })),
  );

  return (
    <box flexDirection="column" flexGrow={1} alignItems="center">
      <Welcome project={whereName(chat.where, place)} {...{ connection, recent, width, tall }} />
      {editing ? (
        <StartEditing layout={layout} width={width} />
      ) : (
        <StartComposer {...{ place, chat, width, tall, leave }} hasRecent={recent.length > 0} />
      )}
      <StartPickers place={place} chat={chat} />
    </box>
  );
};
