import { createFileRoute, redirect } from '@tanstack/react-router';

// The Board is gone and todos are the backlog now, so an old link to it opens Todos.
export const Route = createFileRoute('/_workspace/board')({
  beforeLoad: () => {
    throw redirect({ to: '/todos', replace: true });
  },
});
