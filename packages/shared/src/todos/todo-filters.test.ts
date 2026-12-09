import { expect, it } from 'bun:test';

import { filterTodos, projectOptions, stateCounts } from './todo-filters';
import type { FilterState, TodoFilters } from './todo-filters';
import fixture from './todo-filters.fixtures.json';
import { todoProject } from './todo-list';
import type { TodoWork } from './todo-list';

const work = fixture.work as Record<string, TodoWork['state'] | undefined>;
const names: Record<string, string> = fixture.names;

const states = new Map(
  fixture.todos.map((todo): [string, FilterState] => {
    const state = work[todo.id];

    return [
      todo.id,
      {
        project: todoProject(todo, fixture.jiraProjects),
        ...(state ? { work: { state } } : {}),
      },
    ];
  }),
);

it.each(fixture.cases)('$name', ({ filters, kept }) => {
  const shown = filterTodos(fixture.todos, states, filters as TodoFilters);

  expect(shown.map((todo) => todo.id)).toEqual(kept);
});

it('counts each state over the todos given, an unanswered one in none', () => {
  expect(stateCounts(fixture.todos, states)).toEqual(fixture.counts);
});

it('lists the projects todos count under by the name each shows, then by path', () => {
  expect(
    projectOptions(fixture.todos, states, (path) => names[path] ?? path).map(
      ({ id, label, count }) => ({ path: id, name: label, count }),
    ),
  ).toEqual(fixture.projects);
});
