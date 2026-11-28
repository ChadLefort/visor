import {
  FRAME_GRID,
  FRAME_PANEL,
  type FrameLayout,
  type FrameWeatherNow,
} from '@visor/shared/frame';
import { frameCondition } from '@visor/shared/frame-conditions';
import type { FrameIconName } from '@visor/shared/frame-icons';
import {
  type CSSProperties,
  type FC,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { useNow } from '~/web/shared/useNow';

import { FrameIcon } from './FrameIcon';
import { clockFace, longDay } from './layout-editor';
import './frame-stage.css';

const WIDTH = FRAME_GRID.columns * FRAME_GRID.cell;
const HEIGHT = FRAME_GRID.rows * FRAME_GRID.cell;

// The largest scale at which the frame's 1280 by 800 fits the box it's given.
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

/** A room as its chip shows it. */
export type AreaChip = { id: string; name: string; icon?: FrameIconName };

/** A tab as the header names it. */
export type StageTab = { id: string; title: string; icon?: FrameIconName; on: boolean };

type StageProps = {
  /** Draws the photo behind the cards, as the idle screen does. */
  photo?: string;
  /** How see-through the cards over the photo are and how far it blurs behind them. */
  panel?: Pick<FrameLayout, 'panelOpacity' | 'panelBlur'>;
  /** The tab names the header row shows; none for the idle screen, which has no header. */
  tabs?: StageTab[];
  /** The weather now, for the header's second line. */
  weather?: FrameWeatherNow;
  /** Night's dim clock instead of anything else. */
  night?: boolean;
  /** A tab's area chips under the header, All first. */
  chips?: AreaChip[];
  /** The picked chip's area; none is All. */
  area?: string | undefined;
  /** Makes the chips pickable. */
  onArea?: (area: string | undefined) => void;
  children?: ReactNode;
  stageRef?: Ref<HTMLDivElement>;
};

/**
 * The frame's screen at its real size, 1280 by 800 with 80 pixel cells and its own type sizes,
 * scaled as a whole with one transform to the largest 16:10 that fits, so text and graphics keep
 * the frame's proportions.
 */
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

  // The cards over the photo as the frame draws them: the theme's background at the owner's
  // opacity, the photo behind blurred as far as they chose.
  const look = {
    '--fc-panel-opacity': `${panel?.panelOpacity ?? FRAME_PANEL.opacity.default}%`,
    '--fc-panel-blur': `${blur}px`,
  } as CSSProperties;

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

// The tab's rooms as the frame draws them under its header: All, then each room. With `onArea`,
// picking one shows that room's cards as the frame packs them.
const AreaChips: FC<{
  rooms: AreaChip[];
  area?: string | undefined;
  onArea?: ((area: string | undefined) => void) | undefined;
}> = ({ rooms, area, onArea }) => {
  const items: { id?: string; name: string; icon?: FrameIconName }[] = [
    { id: undefined, name: 'All' },
    ...rooms,
  ];

  if (!onArea)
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

// The frame's header row, as the frame draws it: the mascot, the time, the day and the weather,
// and the tabs with the shown one on.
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
