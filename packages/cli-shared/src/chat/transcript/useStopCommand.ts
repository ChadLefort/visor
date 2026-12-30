import { useApp } from '@visor/cli-shared/app/context';
import { attempt } from '@visor/cli-shared/hooks/useRun';
import type { Move } from '@visor/cli-shared/navigation/moves';

import { conversationActions } from '../backend/actions';
import { useChatStore } from '../screen/store';
import { runningCommand } from './transcript-rows';
import type { TranscriptRow } from './transcript-rows';

export const useStopCommand = () => {
  const { chats } = useApp();
  const store = useChatStore();

  return (row: TranscriptRow): Move | undefined => {
    const command = runningCommand(row);
    const { key = '' } = store.getState();

    return (
      command && {
        key: 'x',
        label: 'Stop command',
        run: () => attempt(() => conversationActions(chats, key).stopShell(command.requestId)),
      }
    );
  };
};
