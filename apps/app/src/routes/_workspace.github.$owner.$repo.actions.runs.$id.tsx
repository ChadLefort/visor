import { createFileRoute } from '@tanstack/react-router';

import { RunPage } from '@/web/github/RunPage';

export const Route = createFileRoute('/_workspace/github/$owner/$repo/actions/runs/$id')({
  component: RunPage,
});
