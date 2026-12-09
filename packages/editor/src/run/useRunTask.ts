import { useQueryClient } from '@tanstack/react-query';

import { useEditorHost } from '../host';
import { codeFileOptions } from '../queries';
import { taskCommands, taskFiles } from './project-tasks';
import type { TerminalTyping } from './terminal-typing';

// A connection that's down has its own notice, and the shell shows whatever it's sent.
const ignoreFailure = () => {};

export const useRunTask = (
  directory: string | undefined,
  file: string | undefined,
  type: TerminalTyping['type'],
) => {
  const client = useQueryClient();
  const { navigation } = useEditorHost();

  return async () => {
    if (!directory) return;

    const files = new Set(navigation.listedFiles());

    const unread: string[] = [];

    const found = await Promise.all(
      taskFiles(files, file).map(async (path) => {
        const read = await client
          .query({ ...codeFileOptions(directory, path), staleTime: 0 })
          .catch(() => void unread.push(path));

        return read && 'text' in read ? taskCommands(files, path, read.text) : [];
      }),
    );

    navigation.showEditorDialog({
      kind: 'actions',
      label: unread.length
        ? `Tasks, without ${unread.join(', ')}, which couldn’t be read`
        : 'Tasks',
      actions: [...new Set(found.flat())].map((command) => ({
        title: command,
        run: () => type(command, ignoreFailure),
      })),
    });
  };
};
