import { definition } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import { FlaskConical, TestTubeDiagonal } from 'lucide-react';

import type { FileSession } from '../file-editor/session';
import { cursorPlace } from '../file-editor/status';
import { RUN_TEST, RUN_TEST_FILE } from '../tab-commands';
import type { TerminalTyping } from './terminal-typing';
import { testCommand } from './test-commands';
import { isTestFile, testLanguage, testsAround } from './test-names';

const namesHere = ({ path, view }: FileSession) => {
  const language = testLanguage(path);

  if (!language || !view) return [];

  const { state } = view;
  const line = cursorPlace(state).line - 1;

  return testsAround(language, state.doc.toString(), line);
};

const typeTestCommand = async (
  session: FileSession,
  type: TerminalTyping['type'],
  names?: ReturnType<typeof namesHere>,
) => {
  const say = (text: string) => session.announce(text);
  let unread: string | undefined;

  const command = await testCommand(
    {
      files: new Set(session.navigation.listedFiles()),
      path: session.path,
      readText: async (path) => {
        const file = await session.files.read(path).catch(() => {
          unread ??= path;
        });

        return file && 'text' in file ? file.text : undefined;
      },
    },
    names,
  );

  if (!command && unread) say(`Couldn’t read ${unread} to see how this project runs its tests`);
  else if (!command) say('This project doesn’t say how it runs its tests');
  else if (!type(command, say)) say('There’s no terminal for this directory');
};

const runTestHere = (session: FileSession, type: TerminalTyping['type']) => {
  const names = namesHere(session);

  if (names.length) void typeTestCommand(session, type, names);
  else session.announce('No test around the cursor');
};

const runFileTests = (session: FileSession, type: TerminalTyping['type']) => {
  if (isTestFile(session.path)) void typeTestCommand(session, type);
  else session.announce('This isn’t a test file');
};

export const runCommands = (session: FileSession, type: TerminalTyping['type']): Command[] => [
  {
    id: RUN_TEST,
    leader: 'leader.run-test' as const,
    label: definition('leader.run-test').label,
    icon: FlaskConical,
    run: () => runTestHere(session, type),
  },
  {
    id: RUN_TEST_FILE,
    leader: 'leader.run-test-file' as const,
    label: definition('leader.run-test-file').label,
    icon: TestTubeDiagonal,
    run: () => runFileTests(session, type),
  },
];
