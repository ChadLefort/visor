import type { QueryClient } from '@tanstack/react-query';
import { codeFoldersOptions, codeTreeOptions } from '@visor/editor/queries';

const folder = '/fixture/project';

export const seedCodeSidebar = (client: QueryClient, state: string | null) => {
  if (state !== 'folders-loading') {
    client.setQueryData(
      codeFoldersOptions.queryKey,
      state === 'folders-empty'
        ? []
        : [
            {
              path: folder,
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
      .build(client, { queryKey: codeFoldersOptions.queryKey })
      .setState({
        data: undefined,
        status: 'error',
        error: new Error('Fixture folders unavailable'),
      });
  }

  if (state === 'tree-error') {
    client
      .getQueryCache()
      .build(client, { queryKey: codeTreeOptions(folder).queryKey })
      .setState({
        status: 'error',
        error: new Error('Fixture tree unavailable'),
      });

    return;
  }

  if (state === 'tree-loading') return;

  client.setQueryData(codeTreeOptions(folder).queryKey, {
    files: state === 'tree-empty' ? [] : [{ path: 'fixture.ts' }],
    truncated: false,
  });
};
