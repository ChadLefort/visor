import { messageFileContext } from '@visor/shared/code/file-context';
import { findMentions } from '@visor/shared/mentions';
import type { SendOutcome } from '@visor/shared/types';

/**
 * A sent message as the page shows it. The backend adds attached files' contents and a note of
 * what it did for Visor; each file shows as a chip instead, after the text when the text doesn't
 * mention it already, and the note as the model it switched to, what the workflow it named did,
 * and a card for each hand-off.
 */
export const sentMessage = (message: string, outcome?: SendOutcome) => {
  const context = messageFileContext(message);
  const { text } = context;
  const { switched, workflow, ids = [] } = outcome ?? {};
  const { paths } = context;

  const named = new Set(
    findMentions(text, { instances: [], models: [], files: paths }).map(({ from, to }) =>
      text.slice(from + 1, to),
    ),
  );

  const rest = paths.filter((path) => !named.has(path)).map((path) => `@${path}`);

  return {
    text: [text, rest.join(' ')].filter(Boolean).join('\n\n'),
    files: paths,
    handOffs: ids,
    ...(switched ? { switched } : {}),
    ...(workflow ? { workflow } : {}),
  };
};
