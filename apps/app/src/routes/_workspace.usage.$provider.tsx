import { noop } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { DEFAULT_USAGE_RANGE } from '@visor/shared/models/usage-history';

import { ProviderUsagePage } from '~/web/usage/ProviderUsagePage';
import { rememberProviderRange, UsageSearchSchema } from '~/web/usage/range-search';
import { providerHistoryQuery } from '~/web/usage/usage-query';

export const Route = createFileRoute('/_workspace/usage/$provider')({
  codeSplitGroupings: [['loader', 'component']],
  validateSearch: UsageSearchSchema,
  loaderDeps: ({ search }) => ({ range: search.span ?? DEFAULT_USAGE_RANGE }),
  beforeLoad: ({ search, cause, params }) => rememberProviderRange({ search, cause }, params),
  loader: ({ context, params, deps }) => {
    void context.queryClient.query(providerHistoryQuery(params.provider, deps.range)).catch(noop);
  },
  component: ProviderUsagePage,
});
