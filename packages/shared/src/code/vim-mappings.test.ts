import { expect, test } from 'bun:test';

import { parseKeybindings } from '../navigation/keybindings';
import { checkVimMapping, mappingKeys, parseVimMappings } from './vim-mappings';
import type { VimMapping } from './vim-mappings';

const insert = (from: string, to: string): VimMapping => ({ mode: 'insert', from, to });

test('what Vim would take is written the way a key press spells it', () => {
  expect(checkVimMapping(insert('jk', '<Esc>'))).toEqual({ mapping: insert('jk', '<Esc>') });
  expect(checkVimMapping(insert(' jk ', '<esc>'))).toEqual({ mapping: insert('jk', '<Esc>') });
  expect(checkVimMapping(insert('<c-s>', ':w<cr>'))).toEqual({
    mapping: insert('<C-s>', ':w<CR>'),
  });
  expect(checkVimMapping(insert('<space>x', 'dd'))).toEqual({ mapping: insert('<Space>x', 'dd') });
  expect(checkVimMapping(insert('<enter>', '<Return>'))).toEqual({
    mapping: insert('<CR>', '<CR>'),
  });
  expect(checkVimMapping(insert('<<', '>>'))).toEqual({ mapping: insert('<<', '>>') });
});

test.each([
  ['', 'x', 'Say which keys to press.'],
  ['   ', 'x', 'Say which keys to press.'],
  ['x', '', 'Say what they should do.'],
  ['<Foo>', 'x', '<Foo> isn’t a key Vim knows.'],
  ['x', '<Foo>', '<Foo> isn’t a key Vim knows.'],
  ['<Q-x>', 'x', '<Q-x> isn’t a key Vim knows.'],
  [':w', 'x', 'Mapped keys can’t start with :.'],
])('%j to %j says what’s wrong', (from, to, problem) => {
  expect(checkVimMapping(insert(from, to))).toEqual({ problem });
});

test('keys split up as Vim reads them', () => {
  expect(mappingKeys('<Space>a<C-x>')).toEqual(['<Space>', 'a', '<C-x>']);
});

test('saved mappings keep their place with the rest, even one that no longer parses', () => {
  const vimMappings = [insert('jk', '<Esc>'), insert('<Foo>', 'x')];

  expect(parseKeybindings({ 'nav.down': ['n'], vimMappings })).toEqual({
    'nav.down': ['n'],
    vimMappings,
  });
  expect(parseKeybindings({ vimMappings: [] })).toEqual({});
});

test('anything but mappings is refused, with extra fields left behind', () => {
  expect(parseVimMappings('jk')).toBeUndefined();
  expect(parseVimMappings([{ mode: 'operator', from: 'a', to: 'b' }])).toBeUndefined();
  expect(parseVimMappings([{ mode: 'normal', from: 1, to: 'b' }])).toBeUndefined();
  expect(parseVimMappings([{ mode: 'normal', from: 'a', to: 'b'.repeat(500) }])).toBeUndefined();
  expect(parseKeybindings({ vimMappings: 'nope' })).toBeUndefined();
  expect(parseVimMappings([{ ...insert('a', 'b'), extra: 1 }])).toEqual([insert('a', 'b')]);
});
