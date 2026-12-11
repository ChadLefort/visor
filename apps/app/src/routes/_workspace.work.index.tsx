import { createFileRoute } from '@tanstack/react-router';

import { preloadNewChat, preloadRun } from '~/web/views/preload';

export const Route = createFileRoute('/_workspace/work/')({
  loaderDeps: ({ search }) => ({ project: search.project }),
  loader: ({ deps }) => (deps.project ? preloadNewChat() : preloadRun()),
});
