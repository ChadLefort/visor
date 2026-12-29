import { expect, it } from 'bun:test';

import { matching, noneMatch, readWanted, severalMatch } from './elements';
import type { Wanted } from './elements';
import type { SnapshotItem } from './snapshot';

const LINES = [
  '- main',
  '  - table',
  '    - row [e1]',
  '      - cell "Ada Lovelace" [e2]',
  '      - button "Edit" [e3]',
  '    - row [e4]',
  String.raw`      - cell "Alan \"M.\" Turing" [e5]`,
  '      - button "Edit" [e6]',
  '  - heading "Save your work" [e7] level=2',
  '  - button "Save" [e8]',
  '  - button "Save as" [e9]',
];

const items: SnapshotItem[] = LINES.map((line) => {
  const [, indent = '', role = '', name = '""', ref] =
    /^( *)- (\w+)(?: ("(?:[^"\\]|\\.)*"))?(?: \[(e\d+)\])?/.exec(line) ?? [];

  return {
    depth: indent.length / 2,
    role,
    name: String(JSON.parse(name)),
    ref,
    flags: [],
    control: role === 'button',
  };
});

const tree = {
  items,
  lines: LINES,
  elements: items.flatMap(({ ref, role, name, control }, at) =>
    ref ? [{ ref, role, name, control, at }] : [],
  ),
};

const found = (node: string) => {
  const wanted: Wanted = readWanted(node);

  return 'ref' in wanted ? [wanted.ref] : matching(tree, wanted).map(({ ref }) => ref);
};

it('reads a number, a whole snapshot line, a kind and name, or a bare name', () => {
  expect(found('e8')).toEqual(['e8']);
  expect(found('- button "Save" [e8] disabled')).toEqual(['e8']);
  expect(found('- row [e4]')).toEqual(['e4']);
  expect(found('checkbox [e8] checked')).toEqual(['e8']);
  expect(found('button "Save"')).toEqual(['e8']);
  expect(found('save as')).toEqual(['e9']);
  expect(found('cell "alan')).toEqual([]);
});

it('prefers the exact name, then a control over text that says the same', () => {
  expect(found('Save')).toEqual(['e8']);
  expect(found('heading "save"')).toEqual(['e7']);
  expect(found('your work')).toEqual(['e7']);
});

it('takes no part of a name when it needs the whole one, and says which come close', () => {
  const wanted = { role: 'button', name: 'Save a' };

  expect(matching(tree, wanted).map(({ ref }) => ref)).toEqual(['e9']);
  expect(matching(tree, wanted, { wholeName: true })).toEqual([]);
  expect(matching(tree, { name: 'save as' }, { wholeName: true }).map(({ ref }) => ref)).toEqual([
    'e9',
  ]);
  expect(noneMatch('button "Save a"', tree, wanted, 10)).toEndWith(
    'The page has:\n- button "Save as" [e9]',
  );
});

it('names a part that has no name of its own by what is in it', () => {
  const rows = matching(tree, { role: 'row', name: 'a' });

  expect(severalMatch('row "a"', tree, rows)).toContain('- row [e1] with "Ada Lovelace"');
});

it('tells elements with one name apart by what they are in', () => {
  expect(found('button "Edit"')).toEqual(['e3', 'e6']);
  expect(found('button "Edit" in row "Ada"')).toEqual(['e3']);
  expect(found(String.raw`button "Edit" in the row "Alan \"M.\" Turing"`)).toEqual(['e6']);
  expect(found('button "Edit" in row "Grace"')).toEqual([]);
  expect(found('row "alan"')).toEqual(['e4']);

  const edits = matching(tree, { role: 'button', name: 'Edit' });

  expect(severalMatch('button "Edit"', tree, edits)).toContain(
    '- button "Edit" [e3] in row "Ada Lovelace"\n- button "Edit" [e6] in row "Alan \\"M.\\" Turing"',
  );
});
