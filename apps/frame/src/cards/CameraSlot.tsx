import type { FrameCard } from '@visor/shared/frame';
import { cameraVariant, type CardSize } from '@visor/shared/frame-cards';

import type { View } from '../active/view';
import { useCameraViews } from '../camera/lazy';
import { lastEvent } from '../camera/ring';
import { useFrame } from '../data/store';
import { CardHead } from '../home/SmallCards';
import { useMinute } from '../time/clock';
import { whenText } from '../time/format';
import { OwnerIcon } from '../ui/OwnerIcon';

import '../camera/card.css';

/** When the doorbell last rang or the camera last saw motion, whichever came last. */
const LastEvent = ({ camera }: { camera: string | undefined }) => {
  const minute = useMinute();
  const event = lastEvent(useFrame('cameras')?.find(({ id }) => id === camera));

  if (!event) return <span className="card-status">Nothing yet</span>;

  return (
    <span className="card-status">
      {event.kind === 'ring' ? 'Rang' : 'Motion'} {whenText(event.at, new Date(minute))}
    </span>
  );
};

/**
 * A camera card: its name and last ring or motion, and from 4 by 3 its live video while the card
 * is in sight, fitted whole. The video's code loads only for a card that shows it. Its arrow opens
 * the camera on its own.
 */
export const CameraSlot = ({
  card,
  size,
  tab,
  onView,
}: {
  card: FrameCard;
  size: CardSize;
  tab: string;
  onView: (view: View) => void;
}) => {
  const camera = card.entity;
  const info = useFrame('cameras')?.find(({ id }) => id === card.entity);
  const title = card.title ?? info?.name ?? card.entity ?? 'Camera';
  const live = cameraVariant(size) === 'live' && card.entity !== undefined;
  const views = useCameraViews(live);

  return (
    <section
      className={live ? 'card camera-card is-live' : 'card camera-card'}
      aria-label={title}
      data-camera={card.entity}
    >
      <CardHead
        glyph={
          <span className="tile-icon">
            <OwnerIcon name={card.icon ?? 'video'} />
          </span>
        }
        name={title}
        status={live ? undefined : <LastEvent camera={card.entity} />}
        {...(camera
          ? { onDetail: () => onView({ tab, detail: { kind: 'camera', id: camera } }) }
          : {})}
      />
      {live && card.entity && views ? <views.LiveCard entity={card.entity} title={title} /> : null}
    </section>
  );
};
