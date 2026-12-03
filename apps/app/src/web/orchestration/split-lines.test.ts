import { expect, test } from 'bun:test';

import { SPLIT_LINE_LIMIT } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';

import { addLine, changeLine, linesProblem, removeLine } from './split-lines';

const line = (id: string): SplitLine => ({ id, title: id, brief: `Do ${id}.` });

test('a new line takes an id from its title that no line or earlier run has', () => {
  const lines = [line('update-the-tests')];

  const added = addLine(lines, { title: 'Update the tests!', brief: 'Again.' }, [
    'update-the-tests-2',
  ]);

  expect(added.map(({ id }) => id)).toEqual(['update-the-tests', 'update-the-tests-3']);
  expect(linesProblem(added)).toBeUndefined();
});

test('a split keeps at least one line and at most its limit', () => {
  const full = Array.from({ length: SPLIT_LINE_LIMIT }, (_, index) => line(`part-${index}`));

  expect(addLine(full, { title: 'One more', brief: 'More.' }, [])).toHaveLength(SPLIT_LINE_LIMIT);
  expect(removeLine([line('only')], 'only')).toHaveLength(1);
  expect(removeLine([line('a'), line('b')], 'a').map(({ id }) => id)).toEqual(['b']);
});

test("an emptied title is refused in the schema's words, and an unset choice goes back", () => {
  const lines = [{ ...line('a'), project: '/projects/studio', chat: true as const }];
  const cleared = changeLine(lines, 'a', { project: undefined, chat: undefined });

  expect(cleared).toEqual([line('a')]);
  expect(JSON.stringify(cleared)).not.toContain('project');
  expect(linesProblem(changeLine(lines, 'a', { title: '  ' }))).toBe('Name this part.');
});
