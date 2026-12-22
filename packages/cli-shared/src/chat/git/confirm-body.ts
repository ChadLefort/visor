import { stripVTControlCharacters } from 'node:util';

import { actionVerb, AGENT_ASK, previewLists, undoNote } from '@visor/shared/git/action-words';
import type { GitPreview } from '@visor/shared/git/git';

import type { Asking } from './useAsking';

type BodyLine = { text: string; tone: 'text' | 'muted' | 'warn' | 'error' };

const previewLines = (preview: GitPreview): BodyLine[] => {
  const { summary, refused } = preview;
  const note = undoNote(preview);

  return [
    { text: summary, tone: 'text' },
    ...(refused ? [{ text: refused, tone: 'warn' as const }] : []),
    ...previewLists(preview).flatMap(({ label, items }): BodyLine[] => [
      { text: '', tone: 'muted' },
      { text: label, tone: 'muted' },
      ...items.map((text) => ({
        text: `  ${text}`,
        tone: items === preview.lost ? ('error' as const) : ('text' as const),
      })),
    ]),
    ...(note
      ? [
          { text: '', tone: 'muted' as const },
          { text: note, tone: 'warn' as const },
        ]
      : []),
  ];
};

export const confirmTitle = (asking: Asking) => {
  if (asking.kind === 'preview') return `${actionVerb(asking.action)}?`;

  return asking.kind === 'agent' ? AGENT_ASK.title : asking.title;
};

const linesOf = (asking: Asking): BodyLine[] => {
  if (asking.kind === 'preview') {
    return asking.preview
      ? previewLines(asking.preview)
      : [{ text: 'Checking what it would do...', tone: 'muted' }];
  }

  return stripVTControlCharacters(asking.message)
    .trimEnd()
    .split('\n')
    .map((text) => ({ text, tone: 'text' }));
};

export const confirmLines = (asking: Asking, width: number) =>
  linesOf(asking).flatMap(({ text, tone }) =>
    Bun.wrapAnsi(text, width, { hard: true, trim: false })
      .split('\n')
      .map((line) => ({ text: line, tone })),
  );
