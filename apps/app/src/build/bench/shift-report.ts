import { largestMove, partsOutOfPlace, screenshotPath } from './shift';
import type { Box, PageShift } from './shift';

const show = (box: Box | null | undefined) =>
  box ? `${box.left}, ${box.top}, ${box.width}×${box.height}` : '-';

const delta = (loading: Box | null | undefined, loaded: Box | null | undefined) => {
  if (!loaded) return loading ? 'gone' : '';

  if (!loading) return 'appeared';

  const moved = [loaded.left - loading.left, loaded.top - loading.top];
  const grew = [loaded.width - loading.width, loaded.height - loading.height];

  return [
    moved.some(Boolean) ? `moved ${moved.join(', ')}` : '',
    grew.some(Boolean) ? `grew ${grew.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
};

const rowsOf = ({ loading, loaded }: PageShift) =>
  loading.rows === null ? '' : `${loading.rows} → ${loaded.rows}`;

const sources = ({ shifts }: PageShift) =>
  shifts
    .toSorted((a, b) => b.value - a.value)
    .slice(0, 3)
    .filter(({ value }) => value >= 0.001)
    .map(({ value, sources: moved }) => `${value.toFixed(3)} ${moved.slice(0, 3).join(' ')}`)
    .join('<br>');

const moves = (result: PageShift) =>
  partsOutOfPlace(result)
    .map((name) => `${name} (${delta(result.loading.boxes[name], result.loaded.boxes[name])})`)
    .join('<br>');

const summary = (results: PageShift[]) => [
  '| page | size | visit | layout shift | while loading | largest move | bones | rows | out of place | largest shifts |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...results.map(
    (result) =>
      `| ${[
        result.page,
        result.size,
        result.visit,
        result.total.toFixed(3),
        result.whileLoading.toFixed(3),
        `${largestMove(result)} px`,
        `${result.loading.bones}${result.unsettled ? ` (${result.loaded.bones} left)` : ''}`,
        rowsOf(result),
        moves(result),
        sources(result),
      ].join(' | ')} |`,
  ),
];

const detail = (result: PageShift, out: string) => [
  `### ${result.page}, ${result.size}, ${result.visit} visit`,
  '',
  `${result.url.replace(/^https?:\/\/[^/]+/, '')}: [loading](${screenshotPath('.', result.page, result.size, result.visit, 'loading')}), [loaded](${screenshotPath('.', result.page, result.size, result.visit, 'loaded')}) in ${out}`,
  '',
  '| part | loading | loaded | change |',
  '| --- | --- | --- | --- |',
  ...Object.keys(result.loaded.boxes)
    .filter((name) => result.loading.boxes[name] || result.loaded.boxes[name])
    .map(
      (name) =>
        `| ${name} | ${show(result.loading.boxes[name])} | ${show(result.loaded.boxes[name])} | ${delta(result.loading.boxes[name], result.loaded.boxes[name])} |`,
    ),
  '',
];

export const shiftReport = (results: PageShift[], missing: string[], out: string) =>
  [
    '# Layout shift by page',
    '',
    'Each page opens with its data held back, then gets it all at once: on a first visit with empty storage, and on a return visit after one visit with nothing held, in the same browser, so what the app remembered is there. Layout shift is Chrome’s score from first paint until the page settled; "while loading" is the part before the data arrived. Chrome doesn’t count content that replaces a skeleton as a shift, so largest move is the furthest a named part in sight moved, in CSS pixels. Bones counts the skeleton’s bones and busy regions; rows counts the skeleton’s rows against the content’s. Out of place lists each named part that moved, resized, or only showed once loaded (left, top, width, height in CSS pixels).',
    '',
    ...(missing.length ? [`The demo had nothing to show for: ${missing.join(', ')}.`, ''] : []),
    ...summary(results),
    '',
    '## Every part',
    '',
    ...results.flatMap((result) => detail(result, out)),
  ].join('\n');
