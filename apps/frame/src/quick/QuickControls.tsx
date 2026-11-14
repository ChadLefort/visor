import { useEffect, useId, useRef } from 'react';

import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { agoText } from '../time/format';
import { Icon } from '../ui/Icon';
import * as look from './look';
import { PhotoChoices } from './PhotoChoices';
import { Screen } from './Screen';

const MINUTE = 60_000;

/** "Connected to Visor on cake.lan", or that it isn't and when it last heard from Visor. */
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
    <div style={look.INFO} role="group" aria-label="This frame">
      <span style={look.dot(live)} aria-hidden="true" />
      <span style={look.INFO_WORDS}>
        {status}
        <span style={look.NOTE}>{['Web version', heard].filter(Boolean).join(' · ')}</span>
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
      <button type="button" style={look.SCRIM} aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <dialog open aria-labelledby={titleId} style={look.SHEET}>
        <div style={look.SHEET_HEAD}>
          <h2 id={titleId} style={look.SHEET_TITLE}>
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
        <div style={look.COLUMNS}>
          <Screen onNightNow={onNightNow} />
          <div style={look.COLUMN}>
            <h3 style={look.HEADING}>Photos</h3>
            <PhotoChoices />
            <FrameInfo />
          </div>
        </div>
      </dialog>
    </>
  );
};
