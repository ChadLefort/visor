import type { JiraBoard } from '@visor/shared/jira-panel';

/** A status agents may be allowed to move tickets to, and whether the board has it. */
export type StatusChip = { name: string; onBoard: boolean };

// Jira and the guard read status names without regard to case.
const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/**
 * The statuses of a board read from Jira, in board order, each once. The built-in board isn't
 * read from Jira, so its statuses are only placeholders and it offers none.
 */
export const boardStatusNames = (board: JiraBoard) =>
  board.id === undefined
    ? []
    : board.columns
        .flatMap(({ statuses }) => statuses.map(({ name }) => name))
        .filter((name, index, names) => names.findIndex((other) => same(other, name)) === index);

/**
 * A chip for each of the board's statuses, in board order and spelled as saved when it is, then
 * one for each saved status the board doesn't have, so none is ever dropped unseen.
 */
export const statusChips = (board: readonly string[], saved: readonly string[]): StatusChip[] => {
  const onBoard = board.map((name) => ({
    name: saved.find((each) => same(each, name)) ?? name,
    onBoard: true,
  }));

  const extras = saved
    .filter((name, index) => saved.indexOf(name) === index)
    .filter((name) => !onBoard.some((chip) => chip.name === name))
    .map((name) => ({ name, onBoard: false }));

  return [...onBoard, ...extras];
};

/** The picked statuses as the setting keeps them: the board's in board order, then the rest. */
export const pickedStatuses = (chips: readonly StatusChip[], picked: (name: string) => boolean) =>
  chips.filter(({ name }) => picked(name)).map(({ name }) => name);

/**
 * Adds statuses typed by name, split at commas, spelled as the board spells them, leaving out one
 * already there in any case.
 */
export const addStatuses = (board: readonly string[], saved: readonly string[], typed: string) => {
  const next = [...saved];

  for (const part of typed.split(',')) {
    const name = part.trim();
    const spelled = board.find((each) => same(each, name)) ?? name;

    if (name && !next.some((each) => same(each, spelled))) next.push(spelled);
  }

  return pickedStatuses(statusChips(board, next), (name) => next.includes(name));
};
