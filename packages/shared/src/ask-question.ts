import * as z from 'zod/mini';

const QuestionSchema = z.object({ question: z.string(), options: z.array(z.unknown()) });

const OptionSchema = z.object({
  label: z.string(),
  description: z.catch(z.optional(z.string()), undefined),
});

export type AskedQuestion = {
  question: string;
  options: { label: string; description?: string }[];
};

export const readAskedQuestion = (input: unknown): AskedQuestion | undefined => {
  const asked = QuestionSchema.safeParse(input);

  if (!asked.success) return undefined;

  const options = asked.data.options.flatMap((option) => {
    const offered = OptionSchema.safeParse(option);

    if (!offered.success) return [];

    const { label, description } = offered.data;

    return [{ label, ...(description === undefined ? {} : { description }) }];
  });

  return { question: asked.data.question, options };
};
