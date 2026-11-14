import { createFileRoute } from '@tanstack/react-router';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

import { rememberSearch } from '@/web/router/remembered-search';

const SearchSchema = searchSchema({
  show: listParam(z.string().check(z.regex(/^[a-z-]{1,30}$/))),
  q: param(z.string().check(z.minLength(1), z.maxLength(200))),
});

// The workspace renders this view itself from the path; its filters live in the address.
export const Route = createFileRoute('/_workspace/board')({
  validateSearch: SearchSchema,
  beforeLoad: rememberSearch('/board', SearchSchema),
});
