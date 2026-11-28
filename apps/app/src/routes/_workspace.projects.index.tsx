import { createFileRoute } from '@tanstack/react-router';

import { preloadNewChat } from '~/web/views/preload';

// The workspace renders this view itself from the path. Projects lists them, and only a chosen
// project shows a composer.
export const Route = createFileRoute('/_workspace/projects/')({
  loaderDeps: ({ search }) => ({ project: search.project }),
  loader: ({ deps }) => (deps.project ? preloadNewChat() : undefined),
});
