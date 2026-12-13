import { PULL_REFRESH } from '@visor/brand/loading-ring';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { createPortal } from 'react-dom';

import './assets/pull-refresh.css';

export type Pull = {
  top: number;
  left: number;
  width: number;
  distance: number;
  refreshing: boolean;
  host: HTMLElement;
};

export const PullRing = ({ pull }: { pull: Pull }) => {
  const distance = pull.refreshing ? PULL_REFRESH.trigger : pull.distance;
  const fit = pull.refreshing ? 1 : Math.min(1, distance / PULL_REFRESH.appear);

  return createPortal(
    <div
      className="pull-refresh"
      style={cssVars({
        '--pull-top': `${pull.top}px`,
        '--pull-left': `${pull.left}px`,
        '--pull-width': `${pull.width}px`,
        '--pull-y': `${(distance - PULL_REFRESH.size) / 2}px`,
        '--pull-still': `${PULL_REFRESH.stillTop}px`,
        '--pull-fit': fit,
      })}
    >
      <LoadingRing
        size={PULL_REFRESH.size}
        className="pull-refresh-ring"
        {...(pull.refreshing ? {} : { progress: distance / PULL_REFRESH.trigger })}
      />
      {pull.refreshing && (
        <span role="status" className="sr-only">
          Refreshing
        </span>
      )}
    </div>,
    pull.host,
  );
};
