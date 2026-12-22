import { useToast } from '@visor/cli-shared/components/Toast';
import { icons } from '@visor/cli-shared/theme/icons';
import { SPLIT_LINE_LIMIT } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { startLabel } from '@visor/shared/workflow/runs';
import { canAddLine, canRemoveLine, removeLine } from '@visor/shared/workflow/split-lines';

import type { DockCell, DockList } from '../dock/dock-list';
import { OPENS } from '../dock/dock-list';
import { useChat } from '../screen/store';
import { partRow } from './useSplit';
import type { SplitDraft } from './useSplit';

const SAYS_IT_PUBLISHES = 110;

const PUBLISHES: DockCell = { text: 'Opens a pull request  ', color: 'warn' };

const title = (start: string, { chat, started }: SplitDraft) => {
  if (chat) return `${start} from this chat`;

  return started.length ? 'More runs for this split' : 'Split into separate conversations';
};

const partCells = (split: SplitDraft, line: SplitLine, at: number): DockCell[] => {
  const { workflow, stop } = split.plan(line);
  const { name, level } = split.model(line, split.agent);

  const elsewhere = line.project && line.project !== split.home ? `${split.project(line)} · ` : '';

  const stops = stop ? `, stops after ${stop.name}` : '';

  return [
    { text: `${at + 1}  ${line.title}`, color: 'text', lit: true },
    { text: `${elsewhere}${workflow}${split.onPlace(line)}${stops}` },
    { text: [name, level].filter(Boolean).join(' '), color: 'purple' },
  ];
};

export const useSplitList = (split: SplitDraft, width: number): DockList | undefined => {
  const { toast } = useToast();
  const open = useChat((state) => state.open);
  const edit = useChat((state) => state.edit);
  const select = useChat((state) => state.select);
  const { lines, chat, started, change, begin } = split;

  if (!lines.length) return undefined;

  const start = startLabel(lines.length, started.length > 0, chat);

  const add = () => {
    if (canAddLine(lines)) edit({ what: 'part', back: { pane: 'dock' } });
    else toast(`Split into up to ${SPLIT_LINE_LIMIT} parts.`, 'info');
  };

  const remove = (line: SplitLine, at: number) => {
    const beside = lines[at + 1] ?? lines[at - 1];

    if (!canRemoveLine(lines) || !beside) return toast('Keep at least one part.', 'info');

    if (change(removeLine(lines, line.id))) select('dock', partRow(beside.id));
  };

  return {
    id: 'split',
    title: title(start, split),
    icon: icons.sitemap,
    tone: 'warn',
    note: chat
      ? 'This chat stays a chat. Each run stops where its line says and reports back here.'
      : undefined,
    problem: split.problem,
    button: { label: start, hint: 'Start', run: begin },
    ask: 'Start the runs, or say what to change...',
    open: true,
    rows: [
      ...lines.map((line, at) => ({
        id: partRow(line.id),
        cells: partCells(split, line, at),
        end:
          split.plan(line).publishes && width >= SAYS_IT_PUBLISHES ? [PUBLISHES, OPENS] : [OPENS],
        moves: [
          { key: 'enter', label: 'Change', run: () => open('part', line.id) },
          { key: 'a', label: 'Add a part', run: add },
          { key: 'x', label: 'Remove', run: () => remove(line, at) },
        ],
      })),
      {
        id: 'add-part',
        cells: [{ text: '+  Add a part', color: 'primary' }],
        moves: [
          { key: 'enter', label: 'Add a part', run: add },
          { key: 'a', run: add },
        ],
      },
    ],
  };
};
