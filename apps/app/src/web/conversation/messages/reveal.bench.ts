import { followText, startReveal } from './reveal';

const WORDS = 'The companion cube keeps every note under the chamber it belongs to, and says so. ';

const MARKED =
  'Run `bun run check` in **chamber 09**, then read [the notes](https://example.com/9). ';

const ARRIVAL = 30;

const paragraph = (sentence: string, length: number) =>
  sentence.repeat(Math.ceil(length / sentence.length)).slice(0, length);

const arriving = (text: string) => {
  const reveal = startReveal(text.slice(0, -ARRIVAL), 0);

  return () => followText(reveal, text);
};

export const benchmarks: Record<string, () => unknown> = {
  'reveal: 2,000-character paragraph': arriving(paragraph(WORDS, 2000)),
  'reveal: 2,000 characters with code, bold and links': arriving(paragraph(MARKED, 2000)),
  'reveal: tight list of 20': arriving(`- ${WORDS}\n`.repeat(20)),
  'reveal: 300-line code block': arriving(`\`\`\`ts\n${'const cake = lie();\n'.repeat(300)}`),
};
