import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { DiffSkeleton } from '@visor/editor/code-view/DiffSkeleton';

import { AuthGate } from '@/web/auth/AuthGate';
import { GitFileSearchSchema, searchTarget } from '@/web/git/phone-search';
import { PhoneGitFile } from '@/web/git/PhoneGitPages';
import { clientPage } from '@/web/router/client-page';

const GitFileRoute = () => {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: '/git/file' });
  const target = searchTarget(search);

  return (
    <AuthGate pending={<DiffSkeleton label="Reading the change" />}>
      {() =>
        target && search.path ? (
          <PhoneGitFile
            target={target}
            path={search.path}
            side={search.side ?? 'unstaged'}
            onSide={(side) =>
              void navigate({ search: (previous) => ({ ...previous, side }), replace: true })
            }
          />
        ) : null
      }
    </AuthGate>
  );
};

// A changed file's diff alone, which the iPhone app's Git screens open with `?phone=true`.
export const Route = createFileRoute('/git/file')({
  ...clientPage,
  validateSearch: GitFileSearchSchema,
  component: GitFileRoute,
});
