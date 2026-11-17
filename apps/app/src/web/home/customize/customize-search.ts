import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

/** The card picked in Customize Home, so a reload keeps it; one that doesn't parse is dropped. */
export const CustomizeHomeSearchSchema = searchSchema({
  card: param(z.string().check(z.maxLength(40))),
});
