import { expect, test } from 'bun:test';

import { progressCommand } from './progress-command';

const sections = (closed: string[]) => {
  const shut = new Set(closed);

  const command = progressCommand(['todos', 'agents', 'review'], {
    isClosed: (section) => shut.has(section),
    close: (section, isClosed) => {
      if (isClosed) shut.add(section);
      else shut.delete(section);
    },
  });

  return { command, closed: () => [...shut].toSorted() };
};

test('names its sections as a sentence', () => {
  expect(sections([]).command.description).toBe(
    'Show or hide the todos, agents and review sections',
  );
});

test('a named section flips on its own', () => {
  const progress = sections(['agents']);

  progress.command.run(' Agents ');
  expect(progress.closed()).toEqual([]);

  progress.command.run('todos');
  expect(progress.closed()).toEqual(['todos']);
});

test('on its own it opens them all if any is closed, then closes them all', () => {
  const progress = sections(['review']);

  progress.command.run('');
  expect(progress.closed()).toEqual([]);

  progress.command.run('');
  expect(progress.closed()).toEqual(['agents', 'review', 'todos']);
});
