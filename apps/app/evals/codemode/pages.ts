const FILLER = [
  'Subscribe to get updates by mail, chat or feed.',
  'This page refreshes every minute. Times are shown in your own zone.',
  'Past incidents are kept for ninety days, after which only the summary stays.',
  'See the help center for how to read this page and who to ask.',
];

export const longPage = (title: string, lines: readonly string[], paragraphs = 24) => {
  const filler = Array.from(
    { length: paragraphs },
    (_, index) => `${FILLER[index % FILLER.length]} (${title}, note ${index + 1})`,
  );

  const middle = Math.ceil(paragraphs / 2);

  return [`# ${title}`, ...filler.slice(0, middle), ...lines, ...filler.slice(middle)].join('\n\n');
};

export const pagesFor = <T extends { name: string }>(
  base: string,
  items: readonly T[],
  lines: (item: T) => readonly string[],
) =>
  Object.fromEntries(
    items.map((item) => [`${base}/${item.name}`, longPage(item.name, lines(item))]),
  );

export const list = (items: readonly { name: string }[]) =>
  items.map(({ name }) => name).join(', ');
