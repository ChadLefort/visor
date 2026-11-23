import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

/** The Code view's folder, file and line, so a link opens the same spot. */
export const CodeViewSearchSchema = searchSchema({
  folder: param(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  file: param(z.string().check(z.minLength(1), z.maxLength(4096))),
  line: param(z.int().check(z.gt(0))),
  /** The Git panel beside the code, on its Changes or its History. */
  git: param(z.enum(['changes', 'history'])),
});

export type CodeViewSearch = z.infer<typeof CodeViewSearchSchema>;
