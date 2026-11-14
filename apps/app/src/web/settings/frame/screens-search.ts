import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

/**
 * Where the screens editor is: `screen`, `page` and `card`, so a reload or a link keeps the place.
 * One that doesn't parse is dropped, and the editor opens at its first screen, page or no card.
 */
export const ScreensSearchSchema = searchSchema({
  screen: param(z.string().check(z.maxLength(40))),
  page: param(z.int().check(z.minimum(0))),
  card: param(z.string().check(z.maxLength(64))),
});
