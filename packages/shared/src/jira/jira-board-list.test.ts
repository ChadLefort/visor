import { expect, test } from 'bun:test';

import fixtures from './jira-board-list.fixtures.json';
import { boardMatches, groupBoards } from './jira-boards';

for (const { query, groups } of fixtures.groups) {
  test(`finding "${query}" groups boards by project, with the rest last`, () => {
    const found = fixtures.boards.filter((board) => boardMatches(board, query));

    expect(
      groupBoards(found).map(({ key, name, boards }) => ({
        key,
        name,
        boards: boards.map(({ id }) => id),
      })),
    ).toEqual(groups);
  });
}
