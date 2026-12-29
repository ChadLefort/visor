import { useQuery } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { VM_WORDS } from '@visor/shared/vms/vm-words';
import { call } from '@visor/ui/api';
import type { FC } from 'react';

import { vms, VMS_KEY } from './hooks';

const WORDS = VM_WORDS.codeFiles;

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

export const CodeFilesNote: FC<{ ticket: Ticket }> = ({ ticket: { key, branch, updatedAt } }) => {
  const { data } = useQuery({
    queryKey: [...VMS_KEY, 'code-files', key, branch, updatedAt],
    queryFn: ({ signal }) => call(vms['code-files'].$get({ query: { key } }, { init: { signal } })),
  });

  const files = data?.files ?? [];

  if (!files.length) return null;

  return (
    <p className="code-files-note" role="note">
      {(files.length === 1 ? WORDS.one : WORDS.more).replace('{files}', () => LIST.format(files))}
    </p>
  );
};
