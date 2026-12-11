import { noop } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { GithubSearchSchema } from '~/web/github/filters';
import { GithubView } from '~/web/github/GithubView';
import { pullsOptions } from '~/web/github/queries';
import { rememberSearch } from '~/web/router/remembered-search';

export const Route = createFileRoute('/_workspace/github/')({
  codeSplitGroupings: [['loader', 'component']],
  validateSearch: GithubSearchSchema,
  beforeLoad: rememberSearch('/github', GithubSearchSchema),
  loader: ({ context }) => {
    void context.queryClient.query(pullsOptions).catch(noop);
  },
  component: GithubView,
});
