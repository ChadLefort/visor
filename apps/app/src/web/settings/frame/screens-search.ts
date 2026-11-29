import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

export const ScreensSearchSchema = searchSchema({
  screen: param(z.string().check(z.maxLength(40))),
  page: param(z.int().check(z.minimum(0))),
  card: param(z.string().check(z.maxLength(64))),
});
