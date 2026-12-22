import { plainText } from '@visor/shared/transcript/plain-text';

export const conciseResult = (summary: string) => {
  const text = plainText(summary);
  const sentence = /^.*?[.!?](?=\s|$)/.exec(text)?.[0];

  if (sentence && sentence.length <= 180) return sentence;

  if (text.length <= 180) return text;

  const boundary = text.lastIndexOf(' ', 177);

  return `${text.slice(0, boundary > 100 ? boundary : 177)}…`;
};
