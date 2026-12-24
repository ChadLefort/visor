import { expect, test } from 'bun:test';

import { boardWarnings } from '@visor/shared/jira/jira-boards';
import { JiraBoardSchema } from '@visor/shared/jira/jira-panel';

import cases from './jira-mapping.fixtures.json';
import { mappingCards, placeStatus, warningText } from './mapping-lanes';

const [split] = cases;

test.each(cases)('$name', ({ board, cards, warnings }) => {
  const parsed = JiraBoardSchema.parse(board);

  const shown: unknown = {
    cards: mappingCards(parsed),
    warnings: boardWarnings(parsed).map((warning) => ({ ...warning, text: warningText(warning) })),
  };

  expect(shown).toEqual({ cards, warnings });
});

test('moving one status of a column to a stage of its own splits the column', () => {
  const moved = mappingCards(placeStatus(JiraBoardSchema.parse(split?.board), '5', 'stopped'));

  expect(moved.slice(3, 5)).toEqual([
    { id: '4', name: 'Done', place: 'ignore' },
    { id: '5', name: "Won't Do", column: 'Done', place: 'stopped' },
  ]);
});
