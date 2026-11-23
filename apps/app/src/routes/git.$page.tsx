import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';

import { AuthGate } from '@/web/auth/AuthGate';
import { GitPageSearchSchema, searchTarget } from '@/web/git/phone-search';
import { PhoneGitCommit, PhoneGitFile } from '@/web/git/PhoneGitPages';
import { clientPage } from '@/web/router/client-page';

const GitPage = () => {
  const { page } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: '/git/$page' });
  const target = searchTarget(search);

  if (!target) return null;

  return (
    <AuthGate pending={<DiffSkeleton label="Reading Git" />}>
      {() => {
        if (page === 'commit' && search.id)
          return <PhoneGitCommit target={target} id={search.id} />;

        if (page === 'file' && search.path)
          return (
            <PhoneGitFile
              target={target}
              path={search.path}
              side={search.side ?? 'unstaged'}
              onSide={(side) =>
                void navigate({ search: (previous) => ({ ...previous, side }), replace: true })
              }
            />
          );

        return null;
      }}
    </AuthGate>
  );
};

// A changed file's diff (`/git/file`) or a commit (`/git/commit`) alone, which the iPhone app's Git
// screens open with `?phone=true`.
export const Route = createFileRoute('/git/$page')({
  ...clientPage,
  validateSearch: GitPageSearchSchema,
  component: GitPage,
});
