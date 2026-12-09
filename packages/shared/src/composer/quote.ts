export const MAX_QUOTE_LENGTH = 4000;

export const keptQuote = (text: string) => text.trim().slice(0, MAX_QUOTE_LENGTH) || undefined;

export const quotedMessage = (quote: string, content: string) =>
  `${quote
    .trim()
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')}\n\n${content}`;

const QUOTED = /^(?:>[^\n]*\n)+\n/;

export const unquoted = (message: string) => message.replace(QUOTED, '');
