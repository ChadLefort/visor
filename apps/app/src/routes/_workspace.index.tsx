import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_workspace/')({
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/chat', search });
  },
});
