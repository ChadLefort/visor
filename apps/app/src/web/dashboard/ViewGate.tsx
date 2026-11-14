import { Link } from '@tanstack/react-router';
import { viewById, type ViewId } from '@visor/shared/views';
import { Empty } from '@visor/ui/ui';
import type { FC, ReactNode } from 'react';

import { useViewOn } from '@/web/views/useViews';

type TurnedOffProps = { view: ViewId };

/** What a view's pages show while Settings, Sidebar has it turned off. */
const TurnedOff: FC<TurnedOffProps> = ({ view }) => {
  const { title } = viewById(view);

  return (
    <Empty
      title="Turned off in Settings, Sidebar"
      action={
        <Link
          className="button button-primary"
          to="/settings/$section"
          params={{ section: 'sidebar' }}
        >
          Turn it on in Settings
        </Link>
      }
    >
      {title} is out of the rail, the command palette and Needs you.
    </Empty>
  );
};

type ViewGateProps = { view: ViewId; children: ReactNode };

export const ViewGate: FC<ViewGateProps> = ({ view, children }) =>
  useViewOn(view) ? children : <TurnedOff view={view} />;
