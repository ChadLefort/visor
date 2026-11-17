import { expect, it } from 'bun:test';

import { isRedirect } from '@tanstack/react-router';

import { Route } from '@/routes/_workspace.board';

// Old notifications, chips and docs still link to the Board, which is gone: they open Todos.
it('sends an old link to the Board to Todos, leaving its filters behind', () => {
  const enter = Route.options.beforeLoad;

  if (!enter) throw new Error('The Board route has no redirect.');

  try {
    void Reflect.apply(enter, undefined, [{ search: { show: ['ready'], q: 'old' } }]);
    throw new Error('Expected a redirect.');
  } catch (error) {
    expect(isRedirect(error)).toBe(true);

    if (!isRedirect(error)) throw error;

    expect(error.options).toMatchObject({ to: '/todos', replace: true });
    expect(error.options.search).toBeUndefined();
  }
});
