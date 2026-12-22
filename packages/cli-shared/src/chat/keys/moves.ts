import type { CliColor } from '@visor/cli-shared/theme/colors';

import type { ChatState } from '../screen/store';
import type { Hint } from '../window/Hints';

export type Move = { key: string; label: string; run: () => void };

export type PaneMove = Partial<Move> & Pick<Move, 'key'>;

export type Command = Move & { id?: string; icon: string; color: CliColor };

const DRAWN: Readonly<Record<string, string>> = { escape: 'esc', return: 'enter' };

export const pressMove = (moves: readonly PaneMove[], key: string) => {
  const pressed = moves.find((move) => move.key === (DRAWN[key] ?? key));

  pressed?.run?.();

  return pressed !== undefined;
};

export const startsPair = (moves: readonly PaneMove[], key: string) =>
  moves.some((move) => move.key === `${key}${key}`);

export const hintsOf = (moves: readonly PaneMove[]): Hint[] =>
  moves.flatMap(({ key, label, run }) => (label === undefined ? [] : [{ key, label, run }]));

export const withoutHints = (moves: readonly PaneMove[]): PaneMove[] =>
  moves.map(({ key, run }) => ({ key, run }));

export const STEPS: PaneMove = { key: 'j/k', label: 'Move' };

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
