import type { DetailKind } from '../active/view';
import { CameraDetail } from '../camera/CameraDetail';
import { useFrame } from '../data/store';
import { ClimateDetail } from './ClimateDetail';
import { CoverDetail } from './CoverDetail';
import { DetailHeader } from './DetailHeader';
import { FanDetail } from './FanDetail';
import { LightDetail } from './LightDetail';
import { LockDetail } from './LockDetail';
import { MediaDetail } from './MediaDetail';
import { SensorDetail } from './SensorDetail';
import { VacuumDetail } from './VacuumDetail';

const TITLES: Record<DetailKind, string> = {
  light: 'Light',
  climate: 'Thermostat',
  vacuum: 'Vacuum',
  camera: 'Camera',
  cover: 'Cover',
  lock: 'Lock',
  fan: 'Fan',
  sensor: 'Sensor',
  media: 'Speaker',
};

/**
 * A Home detail screen for one pinned entity, or a note that it's no longer pinned, or a camera
 * card's camera, which isn't pinned as an entity.
 */
export const HomeDetail = ({
  detail,
  onBack,
  onOpen,
}: {
  detail: { kind: DetailKind; id: string; steps?: readonly number[] };
  onBack: () => void;
  /** Opens another entity's screen, as a sensor's room readings do. */
  onOpen: (detail: { kind: DetailKind; id: string }) => void;
}) => {
  const entity = useFrame('home')?.entities.find(({ id }) => id === detail.id);

  if (detail.kind === 'camera') return <CameraDetail camera={detail.id} onBack={onBack} />;

  if (!entity)
    return <DetailHeader title={TITLES[detail.kind]} subtitle="No longer pinned" onBack={onBack} />;

  switch (detail.kind) {
    case 'light':
      return <LightDetail entity={entity} steps={detail.steps} onBack={onBack} />;
    case 'climate':
      return <ClimateDetail entity={entity} onBack={onBack} />;
    case 'vacuum':
      return <VacuumDetail entity={entity} onBack={onBack} />;
    case 'cover':
      return <CoverDetail entity={entity} onBack={onBack} />;
    case 'lock':
      return <LockDetail entity={entity} onBack={onBack} />;
    case 'fan':
      return <FanDetail entity={entity} onBack={onBack} />;
    case 'sensor':
      // Keyed, so another sensor's screen starts on its own last day.
      return <SensorDetail key={entity.id} entity={entity} onBack={onBack} onOpen={onOpen} />;
    case 'media':
      return <MediaDetail key={entity.id} entity={entity} onBack={onBack} />;
  }
};
