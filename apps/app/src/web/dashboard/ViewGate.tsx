import { Link } from '@tanstack/react-router';
import { viewById } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import { Empty } from '@visor/ui/feedback/ui';
import type { FC, ReactNode } from 'react';

import { useViewOn } from '~/web/views/useViews';

type TurnedOffProps = { view: ViewId };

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
