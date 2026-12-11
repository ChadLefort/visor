import { noop } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { PullPage } from '~/web/github/PullPage';
import { pullOptions } from '~/web/github/queries';

export const Route = createFileRoute('/_workspace/github/$owner/$repo/pull/$number')({
  codeSplitGroupings: [['loader', 'component']],
  validateSearch: searchSchema({
    tab: param(z.enum(['files', 'checks'])),
    file: param(z.string().check(z.minLength(1), z.maxLength(4096))),
    line: param(z.int().check(z.gt(0))),
  }),
  loader: ({ context, params }) => {
    void context.queryClient
      .query(pullOptions(`${params.owner}/${params.repo}`, Number(params.number)))
      .catch(noop);
  },
  // A new pull request starts fresh, so one PR's draft review and comment never reach another.
  remountDeps: ({ params }) => params,
  component: PullPage,
});
