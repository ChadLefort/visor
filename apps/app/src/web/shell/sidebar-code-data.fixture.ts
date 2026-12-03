import type { QueryClient } from '@tanstack/react-query';
import { codeDirectoriesOptions, codeTreeOptions } from '@visor/editor/queries';

const directory = '/fixture/project';

export const seedCodeSidebar = (client: QueryClient, state: string | null) => {
  if (state !== 'folders-loading') {
    client.setQueryData(
      codeDirectoriesOptions.queryKey,
      state === 'folders-empty'
        ? []
        : [
            {
              path: directory,
              name: 'Fixture project',
              detail: 'Fixture repository',
              terminal: 'fixture-code',
            },
          ],
    );
  }

  if (state === 'folders-error') {
    client
      .getQueryCache()
      .build(client, { queryKey: codeDirectoriesOptions.queryKey })
      .setState({
        data: undefined,
        status: 'error',
        error: new Error('Fixture directories unavailable'),
      });
  }

  if (state === 'tree-error') {
    client
      .getQueryCache()
      .build(client, { queryKey: codeTreeOptions(directory).queryKey })
      .setState({
        status: 'error',
        error: new Error('Fixture tree unavailable'),
      });

    return;
  }

  if (state === 'tree-loading') return;

  client.setQueryData(codeTreeOptions(directory).queryKey, {
    files: state === 'tree-empty' ? [] : [{ path: 'fixture.ts' }],
    truncated: false,
  });
};
