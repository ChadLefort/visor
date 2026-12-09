import type { SendOutcome } from '@visor/shared/chats/transcript';
import { messageFileContext } from '@visor/shared/code/file-context';
import { findMentions } from '@visor/shared/composer/mentions';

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
