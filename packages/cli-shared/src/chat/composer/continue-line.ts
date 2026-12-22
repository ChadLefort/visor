const MARKER = /^(\s*)(?:(>)\s?|([-*+])\s+|(\d{1,9})([.)])\s+)(\[[ xX]\]\s+)?/;

const FENCE = /^\s*(?:```|~~~)/gm;

const nextMarker = ([, indent = '', quote, bullet, number, dot, box]: RegExpExecArray) => {
  const mark = quote ?? bullet ?? `${Number(number) + 1}${dot}`;

  return `${indent}${mark} ${box ? '[ ] ' : ''}`;
};

export const continueLine = (text: string, cursor: number) => {
  const before = text.slice(0, cursor);

  if ((before.match(FENCE)?.length ?? 0) % 2) return undefined;

  const start = before.lastIndexOf('\n') + 1;
  const end = text.indexOf('\n', cursor);
  const line = text.slice(start, end < 0 ? text.length : end);
  const marker = MARKER.exec(line);

  if (!marker || cursor < start + marker[0].length) return undefined;

  if (!line.slice(marker[0].length).trim()) {
    return { content: text.slice(0, start) + text.slice(start + line.length), cursor: start };
  }

  const added = `\n${nextMarker(marker)}`;

  return { content: before + added + text.slice(cursor), cursor: cursor + added.length };
};
