import { type ErrorComponentProps, Link, useLocation, useRouter } from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import { Bone } from '@visor/ui/Skeleton';
import { copyText } from '@visor/ui/useCopy';
import { Compass, RotateCcw, TriangleAlert } from 'lucide-react';
import type { FC } from 'react';

import { PageRowsSkeleton } from '@/web/panels/PageSkeletons';

import { isChunkLoadError } from './new-build';

import './assets/route-states.css';

// Shown while a route's code or data loads: a page's title over a card of rows, the shape most
// pages share. It waits a beat before showing, so fast navigations don't flash.
export const RoutePending: FC = () => (
  <div className="page">
    <header className="page-header">
      <div className="page-title">
        <h1>
          <Bone width={140} />
        </h1>
      </div>
    </header>
    <PageRowsSkeleton label="Opening" groups={[4]} />
  </div>
);

const errorDetails = (error: unknown) => {
  if (error instanceof Error)
    return [`${error.name}: ${error.message}`, error.stack?.split('\n').slice(1, 12).join('\n')]
      .filter(Boolean)
      .join('\n');

  return String(error);
};

export const RouteError: FC<ErrorComponentProps> = ({ error, reset }) => {
  const router = useRouter();
  const location = useLocation();
  const details = `Path: ${location.href}\n${errorDetails(error)}`;

  return (
    <div className="route-state" role="alert">
      <TriangleAlert size={28} className="route-state-icon route-state-danger" aria-hidden="true" />
      <h1>This page hit an error</h1>
      <p>Visor is still running. Try the page again, or go back to Chat.</p>
      <div className="route-state-actions">
        <Button
          className="button button-primary"
          onPress={() => {
            // A file of an older build is gone, so only the page reloaded brings it.
            if (isChunkLoadError(error)) {
              window.location.reload();

              return;
            }

            reset();
            void router.invalidate();
          }}
        >
          <RotateCcw size={16} />
          Try again
        </Button>
        <Link className="button button-quiet" to="/chat">
          Chat
        </Link>
      </div>
      <details className="route-state-details">
        <summary className="disclosure-summary">Technical details</summary>
        <pre>{details}</pre>
        <Button className="text-button" onPress={() => void copyText(details)}>
          Copy details
        </Button>
      </details>
    </div>
  );
};

export const RouteNotFound: FC = () => {
  const location = useLocation();

  return (
    <div className="route-state">
      <Compass size={28} className="route-state-icon" aria-hidden="true" />
      <h1>Nothing lives here</h1>
      <p>
        <code>{location.pathname}</code> isn&apos;t a page in Visor.
      </p>
      <div className="route-state-actions">
        <Link className="button button-primary" to="/chat">
          Go to Chat
        </Link>
      </div>
    </div>
  );
};
