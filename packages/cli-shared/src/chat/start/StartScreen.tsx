import { spinnerAt, useFrame } from '@visor/cli-shared/components/frames';
import { Hints } from '@visor/cli-shared/components/Hints';
import { useHex } from '@visor/cli-shared/theme/colors';
import { VM_SETUP_WORDS } from '@visor/shared/vms/vm-setup';

import type { Connection } from '../backend/live';
import { editHints } from '../conversation/conversation-hints';
import { Editing } from '../conversation/Editing';
import { cancelMove, holdsEditor } from '../conversation/interrupt';
import { useVmDoing } from '../facts/vms';
import { usePaneHints, usePaneMoves } from '../keys/keys';
import type { ChatLayout } from '../screen/layout';
import { useChat } from '../screen/store';
import { useDrawn } from '../screen/useDrawn';
import type { ChatPlace } from '../sidebar/place';
import type { Editor } from '../window/editor';
import { useTodoEditor } from '../work/useTodoEditor';
import { StartComposer } from './StartComposer';
import { StartPickers } from './StartPickers';
import { useNewChat } from './useNewChat';
import { Welcome } from './Welcome';
import { whereName } from './where';

const WIDTH = 104;

type StartingProps = { content: string; setupKey: string | undefined };

const Starting = ({ content, setupKey }: StartingProps) => {
  const hex = useHex();
  const doing = useVmDoing(setupKey);
  const spinner = spinnerAt(useFrame());

  return (
    <box flexDirection="column" flexGrow={1} alignItems="center" justifyContent="center" gap={1}>
      <text fg={hex.text} wrapMode="word" maxWidth={WIDTH}>
        {content}
      </text>
      <text fg={hex.muted}>
        <span fg={hex.info}>{spinner}</span>
        {`  ${doing && doing !== 'stopped' ? VM_SETUP_WORDS[doing] : 'Starting the chat...'}`}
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
  connection: Connection;
  layout: ChatLayout;
  leave: () => void;
};

export const StartScreen = ({ place, connection, layout, leave }: StartScreenProps) => {
  const chat = useNewChat(place);
  const editing = useChat((state) => state.editing !== undefined);

  useDrawn({});

  if (chat.starting) {
    return <Starting content={chat.starting.shown} setupKey={chat.starting.setupKey} />;
  }

  const { tall } = layout;
  const width = Math.min(WIDTH, layout.columnWidth);

  return (
    <box flexDirection="column" flexGrow={1} alignItems="center">
      <Welcome project={whereName(chat.where, place)} {...{ connection, width, tall }} />
      {editing ? (
        <StartEditing layout={layout} width={width} />
      ) : (
        <StartComposer {...{ place, chat, width, tall, leave }} />
      )}
      <StartPickers place={place} chat={chat} />
    </box>
  );
};
