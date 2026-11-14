import { useQueryClient } from '@tanstack/react-query';

import { useEditorHost } from '../host';
import { codeFileOptions } from '../queries';
import { taskCommands, taskFiles } from './project-tasks';
import { typeInTerminal } from './terminal-typing';

// A connection that's down has its own notice, and the shell shows whatever it's sent.
const ignoreFailure = () => {};

/** Space r t: what this project can run, and only ever what's picked, typed in the terminal. */
export const useRunTask = (folder: string | undefined, file: string | undefined) => {
  const client = useQueryClient();
  const { navigation } = useEditorHost();

  return async () => {
    if (!folder) return;

    const files = new Set(navigation.listedFiles());

    const unread: string[] = [];

    const found = await Promise.all(
      taskFiles(files, file).map(async (path) => {
        const read = await client
          .fetchQuery({ ...codeFileOptions(folder, path), staleTime: 0 })
          .catch(() => void unread.push(path));

        return read && 'text' in read ? taskCommands(files, path, read.text) : [];
      }),
    );

    navigation.showEditorDialog({
      kind: 'actions',
      // A file that couldn't be read has tasks missing from the list, so the list says which.
      label: unread.length
        ? `Tasks, without ${unread.join(', ')}, which couldn’t be read`
        : 'Tasks',
      actions: [...new Set(found.flat())].map((command) => ({
        title: command,
        run: () => typeInTerminal(command, ignoreFailure),
      })),
    });
  };
};
