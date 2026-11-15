// Writes the notices as Markdown: one file per download with every licence text it needs, and the
// repository's own file, which sums them up and lists what needs a decision.
import type { Entry, Fetched } from './components';
import type { Download } from './downloads';
import type { Flag } from './licenses';

const GENERATED =
  'Written by `bun run notices` from `bun.lock`, the installed packages and the sources each download is built from. Edit `tooling/notices`, not this file.';

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\n/g, ' ');

const label = (entry: Entry) =>
  [
    entry.name,
    ...(entry.platforms ? [`(${entry.platforms.join(', ')} only)`] : []),
    ...(entry.whole ? ['(copied whole)'] : []),
  ].join(' ');

const byName = (a: Entry, b: Entry) =>
  a.name.localeCompare(b.name) || a.version.localeCompare(b.version);

/** How many components each licence covers, most first. */
const counts = (entries: Entry[]) => {
  const tally = new Map<string, number>();

  for (const entry of entries) tally.set(entry.chosen, (tally.get(entry.chosen) ?? 0) + 1);

  return [...tally].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
};

const table = (headings: string[], rows: string[][]) =>
  [
    `| ${headings.join(' | ')} |`,
    `| ${headings.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ].join('\n');

const fence = (text: string) => `~~~~text\n${text}\n~~~~`;

/** The licence texts, each written once with every component it covers. */
const texts = (entries: Entry[]) => {
  const groups = new Map<string, { names: string[]; entry: Entry }>();

  for (const entry of entries) {
    if (!entry.texts.length && !entry.notices.length) continue;

    const key = [...entry.texts, ...entry.notices].map(({ text }) => text).join('\n\0\n');
    const group = groups.get(key) ?? { names: [], entry };

    group.names.push(`${entry.name} ${entry.version}`);
    groups.set(key, group);
  }

  return [...groups.values()].map(({ names, entry }) =>
    [
      `### ${names.join(', ')}`,
      ...entry.texts.map(({ file, text }) => `${file}:\n\n${fence(text)}`),
      ...entry.notices.map(({ file, text }) => `${file}:\n\n${fence(text)}`),
    ].join('\n\n'),
  );
};

const withoutText = (entries: Entry[]) =>
  entries.filter((entry) => !entry.texts.length && entry.license !== 'UNKNOWN');

/** The notices file a download carries. */
export const renderDownload = (download: Download) => {
  const entries = [...download.entries].sort(byName);
  const missing = withoutText(entries);
  const notes = entries.flatMap((entry) => (entry.note ? [`- ${entry.name}: ${entry.note}`] : []));

  return `${[
    '# Third-party notices',
    `This file lists the third-party software in ${download.title}, with the licence texts and notices that travel with it. Visor itself is MIT licensed. ${GENERATED}`,
    '## Licences',
    table(
      ['Licence', 'Components'],
      counts(entries).map(([license, count]) => [license, String(count)]),
    ),
    '## Components',
    table(
      ['Component', 'Version', 'Licence', 'Copyright'],
      entries.map((entry) => [
        label(entry),
        entry.version,
        entry.chosen === entry.license ? entry.license : `${entry.chosen} (of ${entry.license})`,
        entry.copyright.join('; ') || 'Not stated',
      ]),
    ),
    ...(missing.length
      ? [
          '## Licences without their text',
          `These state a licence but ship no text of it, so none is reproduced here: ${missing
            .map((entry) => `${entry.name} ${entry.version} (${entry.license})`)
            .join(', ')}.`,
        ]
      : []),
    ...(notes.length ? ['## Notes', notes.join('\n')] : []),
    '## Licence texts',
    ...texts(entries),
  ].join('\n\n')}\n`;
};

type Seen = { entry: Entry; downloads: Set<string> };

/** Every component across the downloads, once per name and version. */
const everything = (all: Download[]) => {
  const seen = new Map<string, Seen>();

  for (const download of all)
    for (const entry of download.entries) {
      const key = `${entry.name}@${entry.version}`;
      const known = seen.get(key) ?? { entry, downloads: new Set() };

      known.downloads.add(download.title);
      seen.set(key, known);
    }

  return [...seen.values()];
};

const FLAG_ORDER: Flag['kind'][] = ['copyleft', 'no-licence', 'unusual', 'no-text', 'dual'];

const FLAG_HEADINGS: Record<Flag['kind'], string> = {
  copyleft: 'Copyleft and weak copyleft',
  'no-licence': 'No licence',
  unusual: 'Unusual licences or terms',
  'no-text': 'Licence text missing',
  dual: 'Dual licences, and the side Visor takes',
};

const flagged = (seen: Seen[]) =>
  FLAG_ORDER.flatMap((kind) => {
    const rows = seen
      .flatMap(({ entry }) =>
        entry.flags
          .filter((item) => item.kind === kind)
          .map((item) => `- **${entry.name} ${entry.version}**: ${item.why.replace(/\.?$/, '.')}`),
      )
      .sort();

    return rows.length ? [`### ${FLAG_HEADINGS[kind]} (${rows.length})`, rows.join('\n')] : [];
  });

/** The repository's own notices: the downloads, the licence counts, what needs a decision. */
export const renderRoot = (all: Download[], fetched: Fetched[]) => {
  const seen = everything(all);

  return `${[
    '# Third-party notices',
    `Visor is MIT licensed; see [LICENSE](LICENSE). Its downloads also carry other people's work under its own licences. Each download carries its own notices file with every licence text it needs; this file sums them up. ${GENERATED}`,
    '## Downloads',
    table(
      ['Download', 'Notices', 'In the download', 'Components'],
      all.map((download) => [
        download.title,
        `[${download.file}](${download.file})`,
        download.where,
        String(download.entries.length),
      ]),
    ),
    '## Licences across every download',
    table(
      ['Licence', 'Components'],
      counts(seen.map(({ entry }) => entry)).map(([license, count]) => [license, String(count)]),
    ),
    '## Needs attention',
    ...flagged(seen),
    '## Fetched on use',
    'The app downloads these on its owner’s machine the first time they’re used. No download ships them.',
    table(
      ['What', 'Source', 'Licence', 'Note'],
      fetched.map((item) => [
        item.name,
        item.source,
        item.license,
        item.flags.map((flag) => flag.why).join(' '),
      ]),
    ),
  ].join('\n\n')}\n`;
};
