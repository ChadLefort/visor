import * as z from 'zod/mini';

const BlocksSchema = z.array(z.catch(z.object({ text: z.string() }), { text: '' }));

export const toolOutputText = (output: string) => {
  try {
    const blocks = BlocksSchema.safeParse(JSON.parse(output));

    if (blocks.success) return blocks.data.map((block) => block.text).join('\n');
  } catch {
    // Plain text already.
  }

  return output;
};
