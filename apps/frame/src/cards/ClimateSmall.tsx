import { climateStatus } from '@visor/frame-shared/devices/entity-text';
import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import type { View } from '../active/view';
import { CardIcon } from '../ui/OwnerIcon';

export const ClimateSmall = ({
  entity,
  icon,
  tab,
  onView,
}: {
  entity: FrameEntity;
  icon?: FrameIconName;
  tab: string;
  onView: (view: View) => void;
}) => {
  const status = climateStatus(entity);

  return (
    <button
      type="button"
      className="tile climate-small"
      onClick={() => onView({ tab, detail: { kind: 'climate', id: entity.id } })}
    >
      <span className="tile-label">{entity.name}</span>
      <span className="climate-small-value">
        <span className="climate-small-number">
          {entity.target === undefined || status.icon === 'power' ? '' : `${entity.target}°`}
        </span>
        <span className={`climate-small-icon is-${status.tone}`}>
          <CardIcon owner={icon} name={status.icon} size={22} />
        </span>
      </span>
      <span className="tile-state">{status.text}</span>
    </button>
  );
};
