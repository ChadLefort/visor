import type { FrameEntity } from '@visor/shared/frame';
import type { FrameIconName } from '@visor/shared/frame-icons';

import type { View } from '../active/view';
import { climateStatus } from '../home/climate';
import { CardIcon } from '../ui/OwnerIcon';

/** A small thermostat: its target with what it's doing; a tap opens its screen. */
export const ClimateSmall = ({
  entity,
  icon,
  tab,
  onView,
}: {
  entity: FrameEntity;
  /** The owner's icon for the card, in place of what it's doing. */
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
