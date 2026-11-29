import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

export const CustomizeHomeSearchSchema = searchSchema({
  card: param(z.string().check(z.maxLength(40))),
});
