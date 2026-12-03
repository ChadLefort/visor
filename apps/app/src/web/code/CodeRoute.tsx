import { useNavigate, useSearch } from '@tanstack/react-router';
import { CodeBrowser } from '@visor/editor/browser/CodeBrowser';

import { useTerminalLayout } from '~/web/router/workspace-state';

import { useCloseCode, useCodeDirectory, useRememberDirectory } from './hooks';

export const CodeRoute = () => {
  const search = useSearch({ from: '/_workspace/code' });
  const navigate = useNavigate({ from: '/code' });
  const close = useCloseCode();
  const { folder: directory, folders: directories } = useCodeDirectory();
  const [docked, setDocked] = useTerminalLayout();

  useRememberDirectory(directory);

  return (
    <CodeBrowser
      search={search}
      navigate={(change, options) =>
        void navigate({
          search: (previous) => ({ ...previous, ...change }),
          replace: options?.replace,
        })
      }
      directory={directory}
      directories={directories}
      close={close}
      docked={Boolean(docked)}
      closeDocked={() => setDocked(undefined)}
    />
  );
};
