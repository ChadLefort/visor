import { createFileRoute } from '@tanstack/react-router';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';

import { AuthGate } from '@/web/auth/AuthGate';
import { GitCommitSearchSchema, searchTarget } from '@/web/git/phone-search';
import { PhoneGitCommit } from '@/web/git/PhoneGitPages';
import { clientPage } from '@/web/router/client-page';

const GitCommitRoute = () => {
  const search = Route.useSearch();
  const target = searchTarget(search);

  return (
    <AuthGate pending={<DiffSkeleton label="Reading the commit" />}>
      {() => (target && search.id ? <PhoneGitCommit target={target} id={search.id} /> : null)}
    </AuthGate>
  );
};

// A commit alone, which the iPhone app's Git screens open with `?phone=true`.
export const Route = createFileRoute('/git/commit')({
  ...clientPage,
  validateSearch: GitCommitSearchSchema,
  component: GitCommitRoute,
});
