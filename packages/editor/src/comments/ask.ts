import type { EditorView } from '@codemirror/view';

import type { FileSession } from '../file-editor/session';
import { leaveVisual } from '../vim/file-editor-vim';
import { selectedLines } from './comments';
import { askOrOpenBox } from './file-comments';

type Ask = 'explain' | 'fix';

const QUESTIONS: Record<Ask, (subject: string) => string> = {
  explain: (subject) => `Explain ${subject}.`,
  fix: (subject) => `Fix what’s wrong with ${subject}.`,
};

// What's selected, or else the name under the cursor, or else its line.
const subjectHere = ({ state }: EditorView) => {
  const { empty, head } = state.selection.main;

  if (!empty) return 'this code';

  const word = state.wordAt(head);

  return word ? `\`${state.sliceDoc(word.from, word.to)}\`` : 'this line';
};

/** Asks the conversation in this folder about the selection or the cursor, with the lines attached. */
export const askAboutHere = (session: FileSession, ask: Ask) => {
  const { view } = session;

  if (!view) return;

  const question = QUESTIONS[ask](subjectHere(view));
  const { first, last } = selectedLines(view);

  leaveVisual(view);
  askOrOpenBox(session, question, first, last);
};
