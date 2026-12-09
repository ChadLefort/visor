const stringEnd = (text: string, start: number) => {
  const quote = text[start];
  let i = start + 1;

  while (i < text.length && text[i] !== quote && text[i] !== '\n') {
    i += text[i] === '\\' ? 2 : 1;
  }

  return i + 1;
};

const commentEnd = (text: string, start: number) => {
  const close = text.indexOf('*/', start + 2);

  return close === -1 ? text.length : close + 2;
};

const lineAfter = (text: string, start: number) => {
  const end = text.indexOf('\n', start);

  return end === -1 ? text.slice(start) : text.slice(start, end);
};

const blankLineAfter = (text: string, brace: number) => {
  const lineEnd = text.indexOf('\n', brace);

  if (lineEnd === -1 || text.slice(brace + 1, lineEnd).trim() !== '') {
    return undefined;
  }

  const next = lineAfter(text, lineEnd + 1).trim();

  return next !== '' && !next.startsWith('}') ? lineEnd + 1 : undefined;
};

export const addRuleSpacing = (text: string) => {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const positions: number[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === '/' && text[i + 1] === '*') {
      i = commentEnd(text, i);
    } else if (ch === '"' || ch === "'") {
      i = stringEnd(text, i);
    } else {
      const position = ch === '}' ? blankLineAfter(text, i) : undefined;

      if (position !== undefined) {
        positions.push(position);
      }

      i += 1;
    }
  }

  let result = text;

  for (const position of positions.toReversed()) {
    result = result.slice(0, position) + newline + result.slice(position);
  }

  return result;
};
