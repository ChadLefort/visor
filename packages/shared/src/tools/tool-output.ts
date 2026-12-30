import * as z from 'zod/mini';

import { tryParse } from '../try-parse';

const BlocksSchema = z.array(z.catch(z.object({ text: z.string() }), { text: '' }));

export const toolOutputText = (output: string) => {
  const blocks = BlocksSchema.safeParse(tryParse((): unknown => JSON.parse(output)));

  return blocks.success ? blocks.data.map((block) => block.text).join('\n') : output;
};
