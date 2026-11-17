import type { FrameCameraChange, FrameCameraToday } from '@visor/shared/frame-camera';
import { useEffect, useState } from 'react';

import { useLayout } from '../data/layout';
import { showNotice, useFrame } from '../data/store';
import { DetailHeader } from '../home/DetailHeader';
import { Switch } from '../home/LightDetail';
import { useAreaName } from '../home/useAreaName';
import { useHeld } from '../home/useHeld';
import { useMinute } from '../time/clock';
import { momentText } from '../time/moment';
import { OwnerIcon } from '../ui/OwnerIcon';
import { useCameraViews } from './lazy';
import { changeCamera, EVENT_NAMES, fetchCameraToday, quietUntil, ringsOnFrame } from './today';

import './detail.css';

type Kind = FrameCameraToday['events'][number]['kind'];

const ICONS = { ring: 'bell', motion: 'wind' } as const;

/** Today's rings and motion from Visor, read again when the camera rings or sees motion. */
const useToday = (camera: string, ring: string | undefined, motion: string | undefined) => {
  const [today, setToday] = useState<FrameCameraToday>();

  useEffect(() => {
    const abort = new AbortController();

    // One that fails keeps what was there; the last ring and motion still show.
    void fetchCameraToday(camera, abort.signal).then(setToday, () => undefined);

    return () => abort.abort();
  }, [camera, ring, motion]);

  return today;
};

/** A setting as the frame shows it, held until Visor's stream agrees; one that fails says so. */
const useSetting = (camera: string, name: string, current: boolean) => {
  const held = useHeld(current);

  const set = (field: keyof FrameCameraChange, value: boolean) => {
    const settle = held.hold(value);

    changeCamera(camera, { [field]: value }).then(
      () => settle(true),
      () => {
        settle(false);
        showNotice(`Couldn't change ${name}. It stays as it was.`);
      },
    );
  };

  return [held.value, set] as const;
};

const Last = ({ kind, at, now }: { kind: Kind; at: string | undefined; now: number }) => (
  <section className="camera-last" aria-label={kind === 'ring' ? 'Last ring' : 'Last motion'}>
    <h2>{kind === 'ring' ? 'Last ring' : 'Last motion'}</h2>
    <span className={kind === 'ring' ? 'camera-last-time is-ring' : 'camera-last-time'}>
      <OwnerIcon name={ICONS[kind]} size={26} />
      {at ? momentText(new Date(at), new Date(now)) : 'Not yet'}
    </span>
  </section>
);

const Today = ({ today, now }: { today: FrameCameraToday | undefined; now: number }) => (
  <section className="camera-today" aria-labelledby="camera-today">
    <h2 id="camera-today">Today</h2>
    {today && !today.events.length ? <p className="camera-today-empty">Nothing yet today</p> : null}
    <ul>
      {today?.events.map(({ kind, at }) => (
        <li key={`${kind}${at}`} className={kind === 'ring' ? 'is-ring' : undefined}>
          <OwnerIcon name={ICONS[kind]} size={20} />
          <span className="camera-today-name">{EVENT_NAMES[kind]}</span>
          <time dateTime={at}>{momentText(new Date(at), new Date(now))}</time>
        </li>
      ))}
    </ul>
  </section>
);

/**
 * A camera on its own, from its card's arrow: the same live feed as the card, the last ring and
 * motion, today's rings and motion, and the doorbell's settings: whether it fills the frame when
 * it rings, saved as Settings, Frame saves it, and Quiet rings for an hour.
 */
export const CameraDetail = ({ camera, onBack }: { camera: string; onBack: () => void }) => {
  const info = useFrame('cameras')?.find(({ id }) => id === camera);
  const layout = useLayout();

  const card = layout.tabs
    .flatMap((tab) => tab.pages.flatMap((page) => page.cards))
    .find((entry) => entry.kind === 'camera' && entry.entity === camera);

  const title = card?.title ?? info?.name ?? 'Camera';
  const area = useAreaName(info?.area);
  const now = useMinute();
  const views = useCameraViews(true);
  const today = useToday(camera, info?.ring, info?.motion);
  const until = quietUntil(info, now);
  const [ring, setRing] = useSetting(camera, 'the doorbell', ringsOnFrame(layout, camera));
  const [quiet, setQuiet] = useSetting(camera, 'Quiet rings', until !== undefined);

  return (
    <div className="detail">
      <DetailHeader
        title={title}
        subtitle={area === undefined ? 'Live' : `${area}, live`}
        onBack={onBack}
      />
      <div className="detail-body camera-detail">
        <div className="camera-detail-video">
          {views ? <views.LiveCard entity={camera} title={title} /> : null}
        </div>
        <div className="camera-detail-side">
          <div className="camera-lasts">
            <Last kind="ring" at={info?.ring} now={now} />
            <Last kind="motion" at={info?.motion} now={now} />
          </div>
          <Today today={today} now={now} />
          <section className="camera-settings" aria-label="Doorbell">
            <div className="camera-setting">
              <span>Fill the frame when the doorbell rings</span>
              <Switch
                on={ring}
                label="Fill the frame when the doorbell rings"
                onToggle={() => setRing('ring', !ring)}
              />
            </div>
            <div className="camera-setting">
              <span>
                Quiet rings for an hour
                {quiet && until ? <small>Until {momentText(until, new Date(now))}</small> : null}
              </span>
              <Switch
                on={quiet}
                label="Quiet rings for an hour"
                onToggle={() => setQuiet('quiet', !quiet)}
              />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
