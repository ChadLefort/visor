import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { CodeBrowser } from '@visor/editor/browser/CodeBrowser';
import { setFileTreeOpen } from '@visor/editor/browser/file-tree';
import { useEffect } from 'react';

import { useMacHost } from '~/web/phone-host/phone-host';
import { useTerminalLayout } from '~/web/router/workspace-state';

import { stepRouterHistory, useCloseCode, useCodeDirectory, useRememberDirectory } from './hooks';

export const CodeRoute = () => {
  const search = useSearch({ from: '/_workspace/code' });
  const navigate = useNavigate({ from: '/code' });
  const router = useRouter();
  const close = useCloseCode();
  const { folder: directory, folders: directories } = useCodeDirectory();
  const [docked, setDocked] = useTerminalLayout();
  const mac = useMacHost();

  useRememberDirectory(directory);
  useEffect(() => {
    if (mac) setFileTreeOpen(false);
  }, [mac]);

  return (
    <CodeBrowser
      search={search}
      navigate={(change, options) =>
        void navigate({
          search: (previous) => ({ ...previous, ...change }),
          replace: options?.replace,
        })
      }
      stepHistory={(direction) => stepRouterHistory(router.history, direction)}
      directory={directory}
      directories={directories}
      close={close}
      docked={Boolean(docked)}
      closeDocked={() => setDocked(undefined)}
    />
  );
};
