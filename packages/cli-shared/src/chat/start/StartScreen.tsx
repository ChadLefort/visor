import { spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { Connection } from '../backend/live';
import { editHints } from '../conversation/conversation-hints';
import { Editing } from '../conversation/Editing';
import { cancelMove, holdsEditor } from '../conversation/interrupt';
import { Hints } from '../keys/Hints';
import { usePaneHints, usePaneMoves } from '../keys/keys';
import type { ChatLayout } from '../screen/layout';
import { useChat } from '../screen/store';
import { useDrawn } from '../screen/useDrawn';
import { recentGroups } from '../sidebar/chat-groups';
import type { ChatGroup } from '../sidebar/chat-groups';
import type { ChatPlace } from '../sidebar/place';
import type { Editor } from '../window/editor';
import { useTodoEditor } from '../work/useTodoEditor';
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

type EditHintsProps = { editor: Editor; width: number };

const StartEditHints = ({ editor, width }: EditHintsProps) => {
  const state = useChat((current) => current);
  const pane = usePaneHints(state.pane, state);
  const hints = holdsEditor(state) ? editHints([cancelMove(state, editor)], editor) : pane;

  return <Hints hints={hints} width={width} />;
};

const StartEditing = ({ layout, width }: { layout: ChatLayout; width: number }) => {
  const editor = useTodoEditor()(useChat((state) => state.editing));

  usePaneMoves('conversation', (state) => (holdsEditor(state) ? [cancelMove(state, editor)] : []));

  return (
    <box flexDirection="column" flexShrink={0} width={width}>
      <Editing editor={editor} layout={{ ...layout, columnWidth: width }} />
      <StartEditHints editor={editor} width={width} />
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

  const recent = recentGroups(groups, RECENT);

  useDrawn({ recent: recent.length > 0 });

  if (chat.starting !== undefined) return <Starting content={chat.starting} />;

  const { tall } = layout;
  const width = Math.min(WIDTH, layout.columnWidth);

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
