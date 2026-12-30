import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { commitRefQuery } from './commit-refs';

const GitModal = lazy(() =>
  import('~/web/git/GitWindow').then((module) => ({ default: module.GitModal })),
);

type CommitChipProps = { conversation: string; hash: string; children?: ReactNode };

export const CommitChip: FC<CommitChipProps> = ({ conversation, hash, children }) => {
  const resolved = useQuery(commitRefQuery(conversation, hash)).data;
  const [open, setOpen] = useState(false);

  if (resolved?.state !== 'found') return children;

  return (
    <>
      <Button
        className="inline-mention git-commit-chip"
        data-mention="commit"
        aria-label={`Commit ${resolved.short}, ${resolved.subject}`}
        onPress={() => setOpen(true)}
      >
        <span className="inline-mention-name">{hash}</span>
      </Button>
      {open && (
        <Suspense>
          <GitModal ticketKey={conversation} commit={resolved.id} isOpen onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  );
};
