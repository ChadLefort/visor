import { cssVars } from '@visor/shared/appearance/css-vars';
import { FRAME_GRID, FRAME_PANEL } from '@visor/shared/frame/frame';
import type { FrameLayout, FrameWeatherNow } from '@visor/shared/frame/frame';
import { frameCondition } from '@visor/shared/frame/frame-conditions';
import type { FrameIconName } from '@visor/shared/frame/frame-icons';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FC, ReactNode, Ref } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { useNow } from '~/web/shared/useNow';

import { FrameIcon } from './FrameIcon';
import { clockFace, longDay } from './layout-editor';
import './frame-stage.css';

const WIDTH = FRAME_GRID.columns * FRAME_GRID.cell;
const HEIGHT = FRAME_GRID.rows * FRAME_GRID.cell;

const useFit = () => {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const node = box.current;

    if (!node) return;

    const read = () => {
      const { width, height } = node.getBoundingClientRect();

      // Less the frame's 6 px bezel each side.
      setScale(Math.max(0, Math.min((width - 12) / WIDTH, (height - 12) / HEIGHT)));
    };

    read();

    if (typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(read);

    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return { box, scale };
};

export type AreaChip = { id: string; name: string; icon?: FrameIconName };

export type StageTab = { id: string; title: string; icon?: FrameIconName; on: boolean };

type StageProps = {
  photo?: string;
  panel?: Pick<FrameLayout, 'panelOpacity' | 'panelBlur'>;
  tabs?: StageTab[];
  weather?: FrameWeatherNow;
  night?: boolean;
  chips?: AreaChip[];
  area?: string | undefined;
  onArea?: (area: string | undefined) => void;
  children?: ReactNode;
  stageRef?: Ref<HTMLDivElement>;
};

export const FrameStage: FC<StageProps> = ({
  photo,
  panel,
  tabs,
  weather,
  night,
  chips,
  area,
  onArea,
  children,
  stageRef,
}) => {
  const { box, scale } = useFit();
  const blur = panel?.panelBlur ?? FRAME_PANEL.blur.default;

  const look = cssVars({
    '--fc-panel-opacity': `${panel?.panelOpacity ?? FRAME_PANEL.opacity.default}%`,
    '--fc-panel-blur': `${blur}px`,
  });

  return (
    <div ref={box} className="frame-stage-box">
      <div className="frame-stage-frame" style={{ width: WIDTH * scale, height: HEIGHT * scale }}>
        <div
          ref={stageRef}
          className="frame-stage"
          data-photo={photo ? '' : undefined}
          data-blur={photo && blur > 0 ? '' : undefined}
          data-night={night ? '' : undefined}
          style={{
            width: WIDTH,
            height: HEIGHT,
            transform: `scale(${scale})`,
            ...(photo ? { backgroundImage: `url("${photo}")`, ...look } : {}),
          }}
        >
          {night ? (
            <NightClock />
          ) : (
            tabs && <FrameHeader tabs={tabs} {...(weather ? { weather } : {})} />
          )}
          {!night && chips && <AreaChips rooms={chips} area={area} onArea={onArea} />}
          {!night && children}
        </div>
      </div>
    </div>
  );
};

const ALL_AREA = '__all__';

const AreaChips: FC<{
  rooms: AreaChip[];
  area?: string | undefined;
  onArea?: ((area: string | undefined) => void) | undefined;
}> = ({ rooms, area, onArea }) => {
  const items: { id?: string; name: string; icon?: FrameIconName }[] = [
    { id: undefined, name: 'All' },
    ...rooms,
  ];

  if (!onArea) {
    return (
      <div className="frame-stage-chips" aria-hidden="true">
        {items.map((room) => (
          <span key={room.id ?? ALL_AREA} data-on={room.id === area ? '' : undefined}>
            {room.icon && <FrameIcon name={room.icon} size={20} />}
            {room.name}
          </span>
        ))}
      </div>
    );
  }

  return (
    <ToggleButtonGroup
      className="frame-stage-chips"
      aria-label="Rooms"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[area ?? ALL_AREA]}
      onSelectionChange={(keys) => {
        const [key] = keys;

        if (key !== undefined) onArea(key === ALL_AREA ? undefined : String(key));
      }}
    >
      {items.map((room) => (
        <ToggleButton
          key={room.id ?? ALL_AREA}
          id={room.id ?? ALL_AREA}
          data-on={room.id === area ? '' : undefined}
        >
          {room.icon && <FrameIcon name={room.icon} size={20} />}
          {room.name}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
};

const NightClock: FC = () => <span className="frame-stage-night">{clockFace(useNow())}</span>;

const FrameHeader: FC<{ tabs: StageTab[]; weather?: FrameWeatherNow }> = ({ tabs, weather }) => {
  const now = useNow();

  return (
    <div className="frame-stage-header" aria-hidden="true">
      <span className="frame-stage-mascot" />
      <span className="frame-stage-time">{clockFace(now)}</span>
      <span className="frame-stage-date">
        <span>{longDay(now)}</span>
        {weather && (
          <span>{`${Math.round(weather.temperature)}°, ${frameCondition(weather.condition).label}`}</span>
        )}
      </span>
      <span className="frame-stage-tabs">
        {tabs.map((tab) => (
          <span key={tab.id} data-on={tab.on ? '' : undefined}>
            {tab.icon && <FrameIcon name={tab.icon} size={18} />}
            {tab.title}
          </span>
        ))}
      </span>
    </div>
  );
};
