import type { Command } from '@visor/ui/commands/registry';
import { FlaskConical, TestTubeDiagonal } from 'lucide-react';

import type { FileSession } from '../file-editor/session';
import { cursorPlace } from '../file-editor/status';
import { RUN_TEST, RUN_TEST_FILE } from '../tab-commands';
import { typeInTerminal } from './terminal-typing';
import { testCommand } from './test-commands';
import { isTestFile, testLanguage, testsAround } from './test-names';

const namesHere = ({ path, view }: FileSession) => {
  const language = testLanguage(path);

  if (!language || !view) return [];

  const { state } = view;
  const line = cursorPlace(state).line - 1;

  return testsAround(language, state.doc.toString(), line);
};

const typeTestCommand = async (session: FileSession, names?: ReturnType<typeof namesHere>) => {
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
  else if (!typeInTerminal(command, say)) say('There’s no terminal for this folder');
};

const runTestHere = (session: FileSession) => {
  const names = namesHere(session);

  if (names.length) void typeTestCommand(session, names);
  else session.announce('No test around the cursor');
};

const runFileTests = (session: FileSession) => {
  if (isTestFile(session.path)) void typeTestCommand(session);
  else session.announce('This isn’t a test file');
};

/** Neotest's keys, which type the test's command in the terminal. They never run on their own. */
export const runCommands = (session: FileSession): Command[] => [
  {
    id: RUN_TEST,
    leader: 'leader.run-test' as const,
    label: 'Run the test under the cursor',
    icon: FlaskConical,
    run: () => runTestHere(session),
  },
  {
    id: RUN_TEST_FILE,
    leader: 'leader.run-test-file' as const,
    label: 'Run this file’s tests',
    icon: TestTubeDiagonal,
    run: () => runFileTests(session),
  },
];
