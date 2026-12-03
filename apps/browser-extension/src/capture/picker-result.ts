import { ExtensionPickSchema } from '@visor/shared/browser/browser-extension';
import * as z from 'zod/mini';

export const PickerResultSchema = z.strictObject({
  action: z.literal('pick-result'),
  nonce: z.uuid(),
  result: z.nullable(
    z.strictObject({
      element: z.nonoptional(ExtensionPickSchema.shape.element),
      box: z.nonoptional(ExtensionPickSchema.shape.box),
      viewport: z.strictObject({
        width: z.number(),
        height: z.number(),
        scrollX: z.number(),
        scrollY: z.number(),
      }),
    }),
  ),
});

export type PickerResult = z.infer<typeof PickerResultSchema>;
