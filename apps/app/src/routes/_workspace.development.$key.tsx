import { createFileRoute, redirect } from '@tanstack/react-router';

// oxlint-disable-next-line visor/comments -- other instances keep the page paths they were sent
// Run links another instance saved before Development became Work still open here.
export const Route = createFileRoute('/_workspace/development/$key')({
  beforeLoad: ({ params, search }) => {
    throw redirect({ to: '/work/$key', params, search, replace: true });
  },
});
