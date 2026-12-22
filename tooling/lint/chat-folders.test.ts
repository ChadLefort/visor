import { expect, test } from 'bun:test';

import { runChatFolderLint } from './chat-folders';
import { inCheckout, lintResult } from './checkout.fixture';

const CHAT = 'packages/cli-shared/src/chat';

const lintChat = (files: Record<string, string>) =>
  inCheckout(
    Object.fromEntries(Object.entries(files).map(([path, text]) => [`${CHAT}/${path}`, text])),
    (cwd) => lintResult(() => runChatFolderLint(cwd)),
  );

test('names the shortest ring and the import behind each step', async () => {
  const { code, output } = await lintChat({
    'dock/Dock.tsx': "import { keys } from '../keys/keys';",
    'keys/keys.ts': "import { store } from '../screen/store';",
    'screen/store.ts':
      "import { Dock } from '../dock/Dock';\nimport { useGit } from '../git/useGit';",
    'git/useGit.ts': "import type { ChatState } from '@visor/cli-shared/chat/screen/store';",
  });

  expect(code).toBe(1);
  expect(output).toMatch(/^ {2}(screen -> git -> screen|git -> screen -> git)$/m);
  expect(output).toContain(`    ${CHAT}/screen/store.ts imports ../git/useGit`);

  expect(output).toContain(`    ${CHAT}/git/useGit.ts imports @visor/cli-shared/chat/screen/store`);

  expect(output).not.toContain('Dock');
});

test('lets folders use each other one way, and tests and fixtures open the whole chat', async () => {
  const result = await lintChat({
    'app/ChatView.tsx':
      "import { Dock } from '../dock/Dock';\nimport { store } from '../screen/store';",
    'app/chat-driver.fixture.tsx': "import { ChatView } from './ChatView';",
    'dock/Dock.tsx': "import { store } from '../screen/store';\nimport { rows } from './rows';",
    'dock/dock.test.tsx': "import { openChat } from '../app/chat-driver.fixture';",
    'dock/git.fixture.ts': "import { ChatView } from '../app/ChatView';",
    'dock/rows.ts': "import { useApp } from '../../app/context';",
    'screen/store.ts': "import { createStore } from 'zustand';",
  });

  expect(result).toEqual({ code: 0, output: '' });
});
