import { expect, it } from 'bun:test';

import { type PromptAction, promptKey, type PromptKind, type PromptState } from './prompt-keys';

// From `text` in normal mode with the cursor at `cursor`, typing in insert mode as the input would.
const keys = (
  text: string,
  cursor: number,
  sequence: readonly string[],
  kind: PromptKind = 'picker',
) => {
  let state: PromptState = { text, cursor, mode: 'normal', pending: '' };
  const actions: PromptAction[] = [];
  const passed: string[] = [];

  for (const key of sequence) {
    const result = promptKey(state, key, kind);

    if (!result) {
      state = {
        ...state,
        text: state.text.slice(0, state.cursor) + key + state.text.slice(state.cursor),
        cursor: state.cursor + 1,
      };
      continue;
    }

    state = result.state;

    if (result.action) actions.push(result.action);

    if (!result.claim) passed.push(key);
  }

  return { ...state, actions, passed };
};

const split = (sequence: string) => [...sequence];

it('moves through the results with j, k, gg and G, with counts', () => {
  expect(keys('query', 0, split('j')).actions).toEqual([{ kind: 'move', motion: 'down' }]);
  expect(keys('query', 0, split('3k')).actions).toEqual([{ kind: 'move', motion: 'up', count: 3 }]);
  expect(keys('query', 0, split('ggG')).actions).toEqual([
    { kind: 'move', motion: 'first' },
    { kind: 'move', motion: 'last' },
  ]);
  expect(keys('query', 0, ['ArrowDown']).actions).toEqual([{ kind: 'move', motion: 'down' }]);
});

it('closes on Esc or q with nothing half typed, and Esc otherwise drops what was', () => {
  expect(keys('query', 0, ['Escape']).actions).toEqual([{ kind: 'close' }]);
  expect(keys('query', 0, ['q']).actions).toEqual([{ kind: 'close' }]);
  expect(keys('query', 0, ['d', 'Escape'])).toMatchObject({ actions: [], pending: '' });
  expect(keys('query', 0, ['2', 'Escape'])).toMatchObject({ actions: [], pending: '' });
});

it('leaves Enter to the results, which open the highlighted one', () => {
  expect(keys('query', 0, ['Enter']).passed).toEqual(['Enter']);
});

it('moves the cursor by characters, words and line ends', () => {
  expect(keys('one two three', 0, split('w')).cursor).toBe(4);
  expect(keys('one two three', 0, split('2w')).cursor).toBe(8);
  expect(keys('one two three', 12, split('b')).cursor).toBe(8);
  expect(keys('one two three', 0, split('e')).cursor).toBe(2);
  expect(keys('one two three', 0, split('$')).cursor).toBe(12);
  expect(keys('one two three', 9, split('0')).cursor).toBe(0);
  expect(keys('abc', 2, split('hh')).cursor).toBe(0);
  expect(keys('abc', 0, split('lll')).cursor).toBe(2);
  expect(keys('a.b', 0, split('w')).cursor).toBe(1);
});

it('deletes and changes with motions, words and the whole prompt', () => {
  expect(keys('one two three', 0, split('dw')).text).toBe('two three');
  expect(keys('one two three', 4, split('d$')).text).toBe('one ');
  expect(keys('one two three', 4, split('db')).text).toBe('two three');
  expect(keys('one two three', 0, split('d2w')).text).toBe('three');
  expect(keys('one two three', 5, split('diw')).text).toBe('one  three');
  expect(keys('one two three', 5, split('daw')).text).toBe('one three');
  expect(keys('one two three', 9, split('daw')).text).toBe('one two');
  expect(keys('one two', 0, split('dd'))).toMatchObject({ text: '', mode: 'normal' });

  expect(keys('one two', 0, [...split('cwx'), 'Escape'])).toMatchObject({
    text: 'x two',
    mode: 'normal',
  });
  expect(keys('one two', 5, split('ciw'))).toMatchObject({ text: 'one ', mode: 'insert' });
  expect(keys('one two', 3, split('cc'))).toMatchObject({ text: '', mode: 'insert' });
});

it('enters insert mode in the right place, and leaves it a character back', () => {
  expect(keys('abc', 1, split('a'))).toMatchObject({ cursor: 2, mode: 'insert' });
  expect(keys('abc', 1, split('A'))).toMatchObject({ cursor: 3, mode: 'insert' });
  expect(keys('abc', 1, split('I'))).toMatchObject({ cursor: 0, mode: 'insert' });
  expect(keys('abc', 2, ['i', 'Escape'])).toMatchObject({ cursor: 1, mode: 'normal' });
  expect(keys('abc', 0, ['A', 'd', 'Escape'])).toMatchObject({ text: 'abcd', cursor: 3 });
});

it('deletes characters and the rest of the prompt', () => {
  expect(keys('abc', 0, split('2x')).text).toBe('c');
  expect(keys('abc', 2, split('X')).text).toBe('ac');
  expect(keys('abc def', 2, split('D'))).toMatchObject({ text: 'ab', cursor: 1 });
  expect(keys('abc def', 2, split('C'))).toMatchObject({ text: 'ab', mode: 'insert' });
  expect(keys('abc', 1, split('sz'))).toMatchObject({ text: 'azc', mode: 'insert' });
  expect(keys('abc', 1, split('S'))).toMatchObject({ text: '', mode: 'insert' });
});

it('hands undo and redo on, and swallows keys that mean nothing here', () => {
  expect(keys('abc', 0, ['u', '<C-r>']).actions).toEqual([{ kind: 'undo' }, { kind: 'redo' }]);
  expect(keys('abc', 0, split('Zy'))).toMatchObject({ text: 'abc', pending: '', passed: [] });
});

it('leaves insert mode’s typing to the input', () => {
  expect(promptKey({ text: '', cursor: 0, mode: 'insert', pending: '' }, 'j')).toBeUndefined();
});

it('passes Esc and Enter on from a plain field, so a search clears and a form submits', () => {
  expect(keys('query', 0, ['Escape'], 'field')).toMatchObject({ actions: [], passed: ['Escape'] });
  expect(keys('query', 0, ['Enter'], 'field')).toMatchObject({ actions: [], passed: ['Enter'] });
  expect(keys('query', 0, ['d', 'Escape'], 'field')).toMatchObject({ pending: '', passed: [] });
  expect(keys('query', 0, ['i', 'x', 'Escape'], 'field')).toMatchObject({
    text: 'xquery',
    mode: 'normal',
    passed: [],
  });
});

it('keeps a plain field’s j, k, gg, G and q on its one line', () => {
  for (const sequence of ['j', 'k', '3j', 'q'])
    expect(keys(' query', 3, split(sequence), 'field')).toMatchObject({
      cursor: 3,
      actions: [],
      passed: [],
    });

  expect(keys(' query', 3, ['ArrowDown', 'ArrowUp'], 'field')).toMatchObject({ actions: [] });
  expect(keys(' query', 4, split('gg'), 'field')).toMatchObject({ cursor: 1, actions: [] });
  expect(keys(' query', 4, split('G'), 'field')).toMatchObject({ cursor: 1, actions: [] });
});

it('edits a plain field as it does a prompt', () => {
  expect(keys('one two', 0, split('dw'), 'field').text).toBe('two');
  expect(keys('abc', 1, split('A'), 'field')).toMatchObject({ cursor: 3, mode: 'insert' });
  expect(keys('abc', 0, ['u'], 'field').actions).toEqual([{ kind: 'undo' }]);
});
