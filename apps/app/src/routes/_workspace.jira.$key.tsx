import { createFileRoute } from '@tanstack/react-router';

import { ticketPullsOptions } from '~/web/github/queries';
import { IssuePage } from '~/web/jira/IssuePage';
import { issueOptions } from '~/web/jira/queries';

export const Route = createFileRoute('/_workspace/jira/$key')({
  // The linked pull requests come from a slow GitHub search, so it starts beside the issue.
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery(issueOptions(params.key));
    void context.queryClient.prefetchQuery(ticketPullsOptions(params.key));
  },
  remountDeps: ({ params }) => params,
  component: IssuePage,
});
