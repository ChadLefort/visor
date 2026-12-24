import { fauxAssistantMessage, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';

import { parseNewChat } from '~/server/chats/actions';

import { OPEN_TICKET_FILES } from '../open-ticket';
import { callTool, reply } from '../replies/replies';
import type { ChatReply } from '../replies/replies';
import type { Story } from '../stories/story';

const COUNCIL = 'second-look';

const COUNCIL_REQUEST = `Check the chamber board before it ships. @council:${COUNCIL}`;

const ORDER = 'Look hardest at the order of the chambers.';
const CARDS = 'Look hardest at what each card says.';

const COUNCIL_FILES = {
  ...OPEN_TICKET_FILES,
  [`.visor/councils/${COUNCIL}.md`]: `---
description: Two models read the work alone, a third checks what they found.
bestOfN:
  workers:
    - model: anthropic/claude-opus-5-6:medium
      taskSuffix: ${ORDER}
    - model: openai-codex/gpt-6.3-astra:medium
      taskSuffix: ${CARDS}
  reviewers:
    - model: anthropic/claude-sonnet-5-6:medium
---

Read src/board.ts and src/chambers.ts and list what would go wrong: $@
`,
};

const FINDING =
  'Ids compare as text, so chamber 100 comes before chamber 11. Compare them as numbers.';

const readBoth = (say: string, ...paths: [string, string]) =>
  fauxAssistantMessage([fauxText(say), ...paths.map((path) => fauxToolCall('read', { path }))], {
    stopReason: 'toolUse',
  });

const workerReply = (task: string, results: number) => {
  if (!results) {
    return readBoth('Reading the board.', 'src/chambers.ts', 'src/board.ts');
  }

  return reply(
    task.includes(ORDER)
      ? `- **Important** \`src/chambers.ts:15\` ${FINDING}`
      : '- **Minor** `src/chambers.ts:8` A chamber without cake has no status.',
  );
};

const reviewerReply = (results: number) =>
  results
    ? reply(
        [
          'One finding holds. A chamber without cake has no status on purpose: its card says **Cake missing**.',
          '',
          `- [ ] **Important** \`src/chambers.ts:15\` ${FINDING} (Source: Worker 1)`,
        ].join('\n'),
      )
    : readBoth('Checking both against the code.', 'src/chambers.ts', 'src/board.test.ts');

const fixReply = (results: number) =>
  results
    ? reply('Fixed. Chamber 100 comes after chamber 11 now.')
    : callTool('Comparing them as numbers.', 'edit', {
        path: 'src/chambers.ts',
        edits: [{ oldText: 'a.id.localeCompare(b.id);', newText: 'Number(a.id) - Number(b.id);' }],
      });

const councilReply: ChatReply = ({ owner, results }) => {
  const [first = ''] = owner;

  if (first.includes('[Review boundaries]')) return reviewerReply(results);

  if (first.includes('You are a worker of that council')) return workerReply(first, results);

  if (!first.includes(COUNCIL)) return undefined;

  if (owner.at(-1)?.includes('Fix these findings')) return fixReply(results);

  return reply(owner.length > 1 ? 'Worth fixing before it ships.' : 'Ready when you are.');
};

export const COUNCIL_STORY = {
  files: COUNCIL_FILES,
  reply: councilReply,
  seed: (app, repository) =>
    app.chats.createChat(
      parseNewChat({ content: COUNCIL_REQUEST, folder: repository, mode: 'folder' }),
    ),
} satisfies Story;
