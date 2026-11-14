import { useNavigate, useSearch } from '@tanstack/react-router';
import { CodeBrowser } from '@visor/editor/browser/CodeBrowser';

import { useTerminalLayout } from '@/web/router/workspace-state';

import { useCloseCode, useCodeFolder, useRememberFolder } from './hooks';

export const CodeRoute = () => {
  const search = useSearch({ from: '/_workspace/code' });
  const navigate = useNavigate({ from: '/code' });
  const close = useCloseCode();
  const { folder, folders } = useCodeFolder();
  const [docked, setDocked] = useTerminalLayout();

  useRememberFolder(folder);

  return (
    <CodeBrowser
      search={search}
      navigate={(change) => void navigate({ search: (previous) => ({ ...previous, ...change }) })}
      folder={folder}
      folders={folders}
      close={close}
      docked={Boolean(docked)}
      closeDocked={() => setDocked(undefined)}
    />
  );
};
