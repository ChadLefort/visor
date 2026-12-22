import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { tabAreas } from '@visor/frame-shared/layout/editor';
import { tabCards } from '@visor/frame-shared/layout/layout';
import type { FrameEntityCatalog, FrameLayout, FrameScreen } from '@visor/frame-shared/wire/frame';
import { CircleDashed } from 'lucide-react';
import { useId } from 'react';
import type { FC } from 'react';
import { Button, Dialog, DialogTrigger, Popover } from 'react-aria-components';

import { FrameIcon } from './FrameIcon';
import { IconPicker } from './IconPicker';

type RoomsProps = {
  layout: FrameLayout;
  tab: FrameScreen;
  catalog?: FrameEntityCatalog;
  onLayout: (layout: FrameLayout, text: string) => void;
};

const withIcon = (layout: FrameLayout, area: string, icon: FrameIconName | undefined) => {
  const { [area]: _old, ...rest } = layout.areaIcons ?? {};

  return { ...layout, areaIcons: icon ? { ...rest, [area]: icon } : rest };
};

export const RoomIcons: FC<RoomsProps> = ({ layout, tab, catalog, onLayout }) => {
  const title = useId();
  const rooms = tabAreas(tabCards(tab), catalog, layout.areaIcons);

  if (!rooms.length) return <p className="se-note">No card on this tab is in a room yet.</p>;

  return (
    <div className="se-stack" role="group" aria-labelledby={title}>
      <span className="se-label" id={title}>
        Rooms
      </span>
      <ul className="se-rooms">
        {rooms.map((room) => (
          <li key={room.id} className="se-room">
            <DialogTrigger>
              <Button className="se-icon se-room-icon" aria-label={`Icon for ${room.name}`}>
                {room.icon ? (
                  <FrameIcon name={room.icon} size={16} />
                ) : (
                  <CircleDashed size={16} aria-hidden="true" />
                )}
              </Button>
              <Popover className="popover se-icon-popover" placement="bottom start">
                <Dialog aria-label={`Icon for ${room.name}`}>
                  <IconPicker
                    autoFocus
                    value={layout.areaIcons?.[room.id]}
                    onChange={(icon) =>
                      onLayout(withIcon(layout, room.id, icon), `Changed ${room.name}'s icon.`)
                    }
                  />
                </Dialog>
              </Popover>
            </DialogTrigger>
            <span className="se-room-name">{room.name}</span>
            {layout.areaIcons?.[room.id] && (
              <Button
                className="se-link"
                onPress={() =>
                  onLayout(
                    withIcon(layout, room.id, undefined),
                    `${room.name} uses Home Assistant's icon.`,
                  )
                }
              >
                Use Home Assistant's
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
