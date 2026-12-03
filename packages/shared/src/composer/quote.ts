export const MAX_QUOTE_LENGTH = 4000;

export const keptQuote = (text: string) => text.trim().slice(0, MAX_QUOTE_LENGTH) || undefined;

export const quotedMessage = (quote: string, content: string) =>
  `${quote
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')}\n\n${content}`;
