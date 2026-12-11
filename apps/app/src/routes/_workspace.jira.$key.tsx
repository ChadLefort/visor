import { noop } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { ticketPullsOptions } from '~/web/github/queries';
import { IssuePage } from '~/web/jira/IssuePage';
import { issueOptions } from '~/web/jira/queries';

export const Route = createFileRoute('/_workspace/jira/$key')({
  codeSplitGroupings: [['loader', 'component']],
  // The linked pull requests come from a slow GitHub search, so it starts beside the issue.
  loader: ({ context, params }) => {
    void context.queryClient.query(issueOptions(params.key)).catch(noop);
    void context.queryClient.query(ticketPullsOptions(params.key)).catch(noop);
  },
  remountDeps: ({ params }) => params,
  component: IssuePage,
});
