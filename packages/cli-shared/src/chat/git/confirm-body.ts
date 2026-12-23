import { stripVTControlCharacters } from 'node:util';

import type { NoteLine } from '@visor/cli-shared/popup/PickerNote';
import { actionVerb, AGENT_ASK, previewLists, undoNote } from '@visor/shared/git/action-words';
import type { GitActionRequest, GitPreview } from '@visor/shared/git/git';

import type { Asking } from './useAsking';

const previewLines = (preview: GitPreview): NoteLine[] => {
  const { summary, refused } = preview;
  const note = undoNote(preview);

  return [
    { text: summary, tone: 'text' },
    ...(refused ? [{ text: refused, tone: 'warn' as const }] : []),
    ...previewLists(preview).flatMap(({ label, items }): NoteLine[] => [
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

const asked = ({ action }: GitActionRequest) => {
  const verb = actionVerb(action);

  if (!('selection' in action)) return verb;

  const { selection } = action;

  return `${verb}: ${'paths' in selection ? selection.paths.join(', ') : selection.path}`;
};

export const confirmTitle = (asking: Asking) => {
  if (asking.kind === 'preview') return `${actionVerb(asking.action)}?`;

  return asking.kind === 'agent' ? AGENT_ASK.title : asking.title;
};

export const confirmLines = (asking: Asking): NoteLine[] => {
  if (asking.kind === 'preview') {
    return asking.preview
      ? previewLines(asking.preview)
      : [{ text: 'Checking what it would do...', tone: 'muted' }];
  }

  if (asking.kind === 'agent') {
    return [
      { text: asking.message, tone: 'text' },
      ...asking.requests.map((request) => ({ text: asked(request), tone: 'muted' as const })),
    ];
  }

  return stripVTControlCharacters(asking.message)
    .trimEnd()
    .split('\n')
    .map((text) => ({ text, tone: 'text' }));
};
