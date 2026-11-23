import { useQuery } from '@tanstack/react-query';
import { Button } from '@visor/ui/controls';
import { type FC, lazy, type ReactNode, Suspense, useState } from 'react';

import { commitRefQuery } from './commit-refs';

const CommitModal = lazy(() =>
  import('@/web/git/GitWindow').then((module) => ({ default: module.CommitModal })),
);

type CommitChipProps = { conversation: string; hash: string; children?: ReactNode };

/**
 * An id a message names: once the conversation's checkout says it's one commit, a chip that opens
 * it in the Git window; until then, or for one that names none or several, the id as written.
 */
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
          <CommitModal ticketKey={conversation} id={resolved.id} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
};
