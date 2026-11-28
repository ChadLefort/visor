import { createFileRoute } from '@tanstack/react-router';

import { serverOptions } from '~/web/servers/queries';
import { rememberServerRange, ServersSearchSchema } from '~/web/servers/range-search';
import { ServerPage } from '~/web/servers/ServerPage';

export const Route = createFileRoute('/_workspace/servers/$id')({
  validateSearch: ServersSearchSchema,
  loaderDeps: ({ search }) => ({ range: search.range ?? '1h' }),
  beforeLoad: ({ search, cause, params }) => rememberServerRange({ search, cause, params }),
  loader: ({ context, params, deps }) => {
    void context.queryClient.prefetchQuery(serverOptions(params.id, deps.range));
  },
  component: ServerPage,
});
