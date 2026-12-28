import type { CouncilMember, CouncilRun } from '@visor/shared/agents/council';
import { fixMessage, parseReport, reportFindings } from '@visor/shared/agents/council-findings';
import type { Finding } from '@visor/shared/agents/council-findings';
import { landedWords } from '@visor/shared/agents/council-progress';
import type { Message } from '@visor/shared/chats/transcript';
import { VM_WORDS } from '@visor/shared/vms/vm-words';

export type ReportRow = { id: string; open: boolean } & (
  | { type: 'council'; name: string }
  | { type: 'review'; title: string }
  | { type: 'prose'; text: string }
  | { type: 'finding'; finding: Finding; fix: string }
  | { type: 'fix'; label: string; fix: string }
  | { type: 'workers'; workers: readonly CouncilMember[] }
  | { type: 'landed'; text: string }
);

export type ReportOptions = {
  runs?: readonly CouncilRun[];
  branch?: string;
  folds: Record<string, boolean>;
};

const findingId = (review: string, { index }: Finding) => `${review}-finding-${index}`;

const fixLabel = (ticked: number, all: number) => {
  const count = ticked || all;
  const which = ticked || all === 1 ? '' : 'all ';

  return `Fix ${which}${count} ${count === 1 ? 'finding' : 'findings'}`;
};

type ReviewOptions = { id: string; name: string; text: string; folds: ReportOptions['folds'] };

const reviewRows = ({ id, name, text, folds }: ReviewOptions): ReportRow[] => {
  const blocks = parseReport(text);
  const findings = reportFindings(blocks);
  const ticked = findings.filter((finding) => folds[findingId(id, finding)]);
  const fix = fixMessage(name, ticked.length ? ticked : findings);

  return [
    ...blocks.flatMap((block): ReportRow[] =>
      block.kind === 'markdown'
        ? [{ type: 'prose', id: `${id}-text-${block.at}`, text: block.text.trim(), open: false }]
        : block.findings.map((finding) => ({
            type: 'finding',
            id: findingId(id, finding),
            finding,
            fix,
            open: ticked.includes(finding),
          })),
    ),
    ...(findings.length
      ? [
          {
            type: 'fix' as const,
            id: `${id}-fix`,
            label: fixLabel(ticked.length, findings.length),
            fix,
            open: false,
          },
        ]
      : []),
  ];
};

type Report = Pick<Message, 'id' | 'text'> & { council: NonNullable<Message['council']> };

export const reportRows = (
  { id: message, text, council: { name, run: runId } }: Report,
  { runs = [], branch = 'this branch', folds }: ReportOptions,
): ReportRow[] => {
  const run = runs.find((each) => each.id === runId);
  const answered = run?.reviews.length ? run : undefined;
  const reviews = answered?.reviews ?? [{ number: 1, text }];
  const notes = answered?.notes?.map((note) => `- ${note}`) ?? [];
  const id = `council-${message}`;
  const landed = run && landedWords(run, branch);
  const workers = run?.members.filter(({ role }) => role === 'worker') ?? [];

  const sections = reviews.flatMap(({ number, text: review }, at): ReportRow[] => {
    const section = `${id}-${number}`;
    const open = folds[section] ?? at === 0;

    const rows: ReportRow[] =
      run?.mode === 'changes'
        ? [{ type: 'prose', id: `${section}-text`, text: review.trim(), open: false }]
        : reviewRows({ id: section, name, text: review, folds });

    return reviews.length === 1
      ? rows
      : [{ type: 'review', id: section, title: `Reviewer ${number}`, open }, ...(open ? rows : [])];
  });

  return [
    { type: 'council', id, name, open: false },
    ...sections,
    ...(notes.length
      ? [
          {
            type: 'prose' as const,
            id: `${id}-notes`,
            text: [VM_WORDS.council, '', ...notes].join('\n'),
            open: false,
          },
        ]
      : []),
    ...(run?.mode === 'changes'
      ? [{ type: 'workers' as const, id: `${id}-workers`, workers, open: false }]
      : []),
    ...(landed ? [{ type: 'landed' as const, id: `${id}-landed`, text: landed, open: false }] : []),
  ];
};

const STILL: ReadonlySet<ReportRow['type']> = new Set(['council', 'prose', 'workers', 'landed']);

export const reportRowOpens = ({ type }: ReportRow) => !STILL.has(type);

export const reportRowSpaced = (row: ReportRow, before?: { type: string }) =>
  before?.type !== 'council' &&
  before?.type !== 'review' &&
  !(row.type === 'finding' && before?.type === 'finding');
