import { KINDS, scriptUse, scriptUseBySize } from './choices';
import type { Comparison } from './compare';
import { compareChats, MEASURES } from './compare';
import type { ChatResult, Run } from './record';
import { median } from './stats';

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

const signed = (value: number) => `${value > 0 ? '+' : ''}${percent(value)}`;

const amount = (name: string, value: number) =>
  name === 'list price' ? `$${value.toFixed(4)}` : value.toFixed(value < 100 ? 1 : 0);

const table = (rows: readonly (readonly string[])[]) => {
  const widths = (rows[0] ?? []).map((_, column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  );

  return rows
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column] ?? 0))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
};

const shares = (rows: readonly { count: number; of: number }[]) =>
  rows.map(({ count, of }) => `${count} of ${of}${of ? `, ${percent(count / of)}` : ''}`);

const TITLES = {
  better: 'Script clearly better',
  worse: 'Script clearly worse',
  either: 'Either is fine',
};

const MISTAKES = { better: ' (the rest are misses)', worse: ' (these are overuse)', either: '' };

const scriptSection = (chats: readonly ChatResult[]) => {
  const kinds = scriptUse(chats);
  const sizes = scriptUseBySize(chats);

  return [
    ...(kinds.length
      ? [
          'Chats that wrote a script, by what was expected',
          table(
            shares(kinds).map((share, index) => {
              const kind = kinds[index]?.kind ?? 'either';

              return [TITLES[kind] + MISTAKES[kind], share];
            }),
          ),
        ]
      : []),
    'Chats that wrote a script, by tool calls made',
    table(shares(sizes).map((share, index) => [sizes[index]?.name ?? '', share])),
  ];
};

const chatName = ({ name, rep, codemode }: ChatResult) =>
  `${name}-${rep}${codemode ? '' : ' (code mode off)'}`;

const verdict = ({
  change,
  range,
  noise,
}: {
  change: number;
  range: readonly [number, number];
  noise: boolean;
}) => [
  signed(change),
  `${signed(range[0])} to ${signed(range[1])}`,
  noise ? 'within noise' : 'real',
];

const spreadText = (
  name: string,
  { median: middle, low, high }: Comparison['measures'][number]['before'],
) => `${amount(name, middle)} (${amount(name, low)} to ${amount(name, high)})`;

const comparisonSection = (
  title: string,
  [beforeName, afterName]: readonly [string, string],
  { cases, right, measures }: Comparison,
) => [
  `${title}, ${cases} cases both have. Median (middle half of the chats), then the change of the average with its 95% range.`,
  table([
    ['', beforeName, afterName, 'change', '95% range', ''],
    ['right', percent(right.before), percent(right.after), ...verdict(right)],
    ...measures.map(({ name, before, after, ...change }) => [
      name,
      spreadText(name, before),
      spreadText(name, after),
      ...verdict(change),
    ]),
  ]),
];

const byMode = (chats: readonly ChatResult[]) => ({
  on: chats.filter(({ codemode }) => codemode),
  off: chats.filter(({ codemode }) => !codemode),
});

const offAndOn = (chats: readonly ChatResult[]) => {
  const { on, off } = byMode(chats);

  if (!on.length || !off.length) return [];

  const kinds = KINDS.filter((kind) => chats.some(({ script }) => script === kind));

  return [
    ...comparisonSection('Code mode off and on', ['off', 'on'], compareChats(off, on)),
    ...kinds.flatMap((kind) => {
      const modes = byMode(chats.filter(({ script }) => script === kind));

      return comparisonSection(TITLES[kind], ['off', 'on'], compareChats(modes.off, modes.on));
    }),
  ];
};

export const runReport = ({ label, model, commit, startedAt, stopped, chats }: Run) => {
  const wrong = chats.filter(({ problems }) => problems.length);
  const cost = chats.reduce((total, chat) => total + chat.cost, 0);

  return [
    `${label}: ${model} at ${commit}, started ${startedAt}`,
    ...(stopped ? [`Stopped early: ${stopped}`] : []),
    `${chats.length - wrong.length} of ${chats.length} chats right, $${cost.toFixed(2)} at list price`,
    ...(wrong.length
      ? [wrong.map((chat) => `${chatName(chat)}: ${chat.problems.join('; ')}`).join('\n')]
      : []),
    `Median chat: ${Object.entries(MEASURES)
      .map(([name, value]) => `${name} ${amount(name, median(chats.map(value)))}`)
      .join(', ')}`,
    ...scriptSection(chats),
    ...offAndOn(chats),
  ].join('\n\n');
};

export const compareReport = (before: Run, after: Run) => {
  const [was, is] = [byMode(before.chats), byMode(after.chats)];

  const sections = [
    { title: 'Code mode on', before: was.on, after: is.on },
    { title: 'Code mode off', before: was.off, after: is.off },
  ].flatMap(({ title, ...sides }) =>
    sides.before.length && sides.after.length
      ? comparisonSection(
          title,
          [before.label, after.label],
          compareChats(sides.before, sides.after),
        )
      : [],
  );

  if (!sections.length) throw new Error('One run had code mode on and the other had it off.');

  return [
    ...sections,
    before.label,
    ...scriptSection(before.chats),
    after.label,
    ...scriptSection(after.chats),
  ].join('\n\n');
};
