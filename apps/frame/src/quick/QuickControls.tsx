import { agoText } from '@visor/frame-shared/devices/format';
import { useEffect, useId, useRef } from 'react';

import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { Icon } from '../ui/Icon';
import { PhotoChoices } from './PhotoChoices';
import { Screen } from './Screen';

import './quick.css';

const MINUTE = 60_000;

const FrameInfo = () => {
  const connection = useFrame('connection');
  const minute = useMinute();
  const host = location.host;
  const live = connection.state === 'live';
  // A live stream hears Visor at least every 25 s; a lost one says when it last did.
  const since = 'since' in connection && !live ? connection.since : undefined;
  const ago = live ? 0 : since === undefined ? undefined : Math.max(0, minute - since);

  const status = live
    ? `Connected to Visor on ${host}`
    : connection.state === 'connecting'
      ? `Connecting to Visor on ${host}`
      : `Not connected to Visor on ${host}`;

  const heard =
    ago === undefined ? undefined : ago < MINUTE ? 'Updated just now' : `Updated ${agoText(ago)}`;

  return (
    <div className="quick-info" role="group" aria-label="This frame">
      <span className={live ? 'quick-dot is-live' : 'quick-dot'} aria-hidden="true" />
      <span className="quick-info-words">
        {status}
        <span className="quick-note">{['Web version', heard].filter(Boolean).join(' · ')}</span>
      </span>
      {/* Reloading the page connects again, with whatever Visor serves now. */}
      <button type="button" className="button" onClick={() => location.reload()}>
        Reload
      </button>
    </div>
  );
};

/**
 * The quick controls, over the tab under the header: the screen's brightness, Stay awake and the
 * night clock on the left, the photos and this frame on the right. A tap on the tint closes it. It
 * opens in place rather than as a modal, whose top layer the brightness's black couldn't cover.
 */
export const QuickControls = ({
  onClose,
  onNightNow,
}: {
  onClose: () => void;
  onNightNow: () => void;
}) => {
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => close.current?.focus(), []);

  return (
    <>
      <button
        type="button"
        className="quick-scrim"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
      />
      <dialog open aria-labelledby={titleId} className="quick-sheet">
        <div className="quick-head">
          <h2 id={titleId} className="quick-title">
            Quick controls
          </h2>
          <button
            ref={close}
            type="button"
            className="icon-button"
            aria-label="Close quick controls"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="quick-columns">
          <Screen onNightNow={onNightNow} />
          <div className="quick-column">
            <h3 className="quick-heading">Photos</h3>
            <PhotoChoices />
            <FrameInfo />
          </div>
        </div>
      </dialog>
    </>
  );
};
