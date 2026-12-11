import { noop } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

import { serverOptions } from '~/web/servers/queries';
import { rememberServerRange, ServersSearchSchema } from '~/web/servers/range-search';
import { ServerPage } from '~/web/servers/ServerPage';

export const Route = createFileRoute('/_workspace/servers/$id')({
  codeSplitGroupings: [['loader', 'component']],
  validateSearch: ServersSearchSchema,
  loaderDeps: ({ search }) => ({ range: search.range ?? '1h' }),
  beforeLoad: ({ search, cause, params }) => rememberServerRange({ search, cause }, params),
  loader: ({ context, params, deps }) => {
    void context.queryClient.query(serverOptions(params.id, deps.range)).catch(noop);
  },
  component: ServerPage,
});
