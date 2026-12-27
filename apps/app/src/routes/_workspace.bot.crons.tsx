import { createFileRoute } from '@tanstack/react-router';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { CronsView } from '~/web/crons/CronsView';
import { rememberSearch } from '~/web/router/remembered-search';

const SearchSchema = searchSchema({
  show: listParam(z.string().check(z.regex(/^[a-z]{1,20}$/))),
  q: param(z.string().check(z.minLength(1), z.maxLength(200))),
});

export const Route = createFileRoute('/_workspace/bot/crons')({
  validateSearch: SearchSchema,
  beforeLoad: rememberSearch('/bot/crons', SearchSchema),
  component: CronsView,
});
