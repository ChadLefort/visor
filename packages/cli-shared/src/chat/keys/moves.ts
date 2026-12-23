import type { Move } from '@visor/cli-shared/navigation/moves';

import type { ChatState } from '../screen/store';

export const leaderMove = ({ setLeader }: Pick<ChatState, 'setLeader'>): Move => ({
  key: 'space',
  label: 'Keys',
  run: () => setLeader(true),
});

export const writeMove = ({ write }: Pick<ChatState, 'write'>): Move => ({
  key: 'i',
  label: 'Write',
  run: write,
});
