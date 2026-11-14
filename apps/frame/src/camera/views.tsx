import type { FrameIconName } from '@visor/shared/frame-icons';
import { useContext, useEffect, useRef } from 'react';

import { DashboardShown } from '../active/shown';
import { OwnerIcon } from '../ui/OwnerIcon';
import { useCameraFeed } from './feed';
import { LiveVideo } from './LiveVideo';
import { cameraError } from './signalling';
import { usePageVisible } from './visible';

import './views.css';

/** A camera card's live video, connected only while the page and the dashboard are in sight. */
export const LiveCard = ({ entity, title }: { entity: string; title: string }) => {
  const visible = usePageVisible();
  const shown = useContext(DashboardShown);
  const { feed, retry } = useCameraFeed(entity, visible && shown);

  return (
    <div className="camera-live">
      <LiveVideo
        stream={feed?.stream}
        label={title}
        className="camera-live-video"
        error={cameraError(feed?.state)}
        onRetry={retry}
      />
    </div>
  );
};

/**
 * The doorbell filling the frame: its live video, its name and "Someone's at the front door". A
 * tap anywhere but the retry button goes back.
 */
export const Takeover = ({
  camera,
  title,
  icon,
  onClose,
}: {
  camera: string;
  title: string;
  icon: FrameIconName;
  onClose: () => void;
}) => {
  const { feed, retry } = useCameraFeed(camera, true);
  const dialog = useRef<HTMLDialogElement>(null);

  // Modal, so it sits above everything else on the page, night included, and holds the focus.
  useEffect(() => {
    const opened = dialog.current;

    if (!opened || opened.open) return undefined;

    opened.showModal();

    return () => opened.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="ring-takeover has-dim"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <LiveVideo
        stream={feed?.stream}
        label={title}
        className="ring-video"
        error={cameraError(feed?.state)}
        onRetry={retry}
      />
      <button type="button" className="ring-dismiss" aria-label="Back" onClick={onClose} />
      <div className="ring-banner">
        <span className="ring-title">
          <OwnerIcon name={icon} size={24} />
          {title}
        </span>
        <strong>Someone’s at the front door</strong>
      </div>
    </dialog>
  );
};
