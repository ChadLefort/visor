import { FRAME_GRID } from '@visor/shared/frame/frame';
import type { FrameCard } from '@visor/shared/frame/frame';
import { CHIPS_CELL } from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import { centerOffset } from '@visor/shared/frame/frame-layout';
import { lightSteps } from '@visor/shared/frame/frame-lights';
import type { CSSProperties } from 'react';

import type { View } from '../active/view';
import { fitted, gridArea } from '../data/layout';
import { useFrame } from '../data/store';
import { Tile } from '../home/Tiles';
import { loadServers } from '../servers/load';
import {
  CalendarSection,
  EventsSection,
  NeedsSection,
  TodosSection,
  WorkingSection,
} from '../today/TodayTab';
import { useModule } from '../useModule';
import { loadWeather } from '../weather/load';
import { CameraSlot } from './CameraSlot';
import { ClockCard } from './ClockCard';

import './cards.css';

const WEATHER = new Set<FrameCard['kind']>(['weather-now', 'weather-hourly', 'weather-daily']);

const SERVERS = new Set<FrameCard['kind']>(['server', 'containers']);

type CardProps = { card: FrameCard; size: CardSize; onView: (view: View) => void; tab: string };

const EntityCard = ({ card, size, onView, tab }: CardProps) => {
  const entity = useFrame('home')?.entities.find(({ id }) => id === card.entity);

  if (!entity) return <div className="card card-missing">Not pinned in Home Assistant</div>;

  const short =
    'shortName' in entity && typeof entity.shortName === 'string' ? entity.shortName : undefined;

  const named = { ...entity, name: card.title ?? short ?? entity.name };

  return (
    <Tile
      entity={named}
      icon={card.icon}
      size={size}
      tab={tab}
      onView={onView}
      controls={card.controls}
      steps={lightSteps(card)}
    />
  );
};

const centered = (cards: readonly FrameCard[], chips: boolean): CSSProperties | undefined => {
  const { x, y } = centerOffset(
    cards.map((card) => fitted(card, true)),
    1,
  );

  if (!x && !y) return undefined;

  const rows = chips ? FRAME_GRID.rows - 1 : FRAME_GRID.rows;

  return { transform: `translate(${(x / FRAME_GRID.columns) * 100}%, ${(y / rows) * 100}%)` };
};

type WeatherModule = Awaited<ReturnType<typeof loadWeather>>;

type ServersModule = Awaited<ReturnType<typeof loadServers>>;

type Opens = { tab: string; onView: (view: View) => void };

type WeatherCardProps = {
  card: FrameCard;
  size: CardSize;
  opens: Opens;
  weather: WeatherModule;
};

const WeatherCard = ({ card, size, opens, weather }: WeatherCardProps) => {
  const label = { title: card.title, icon: card.icon };

  if (card.kind === 'weather-now') return <weather.WeatherNow size={size} opens={opens} />;

  if (card.kind === 'weather-hourly') {
    return <weather.WeatherHours size={size} {...label} opens={opens} />;
  }

  return <weather.WeatherDays {...label} opens={opens} />;
};

type ServersCardProps = {
  card: FrameCard;
  size: CardSize;
  opens: Opens;
  servers: ServersModule;
};

const ServersCard = ({ card, size, opens, servers }: ServersCardProps) =>
  card.kind === 'server' ? (
    <servers.ServerCard card={card} size={size} opens={opens} />
  ) : (
    <servers.BusyContainers title={card.title} icon={card.icon} size={size} />
  );

type ScreenCardProps = CardProps & {
  weather?: WeatherModule;
  servers?: ServersModule;
};

const ScreenCard = ({ card, size, tab, onView, weather, servers }: ScreenCardProps) => {
  const opens = { tab, onView };
  const label = { title: card.title, icon: card.icon };

  if (WEATHER.has(card.kind)) {
    return weather ? <WeatherCard card={card} size={size} opens={opens} weather={weather} /> : null;
  }

  if (SERVERS.has(card.kind)) {
    return servers ? <ServersCard card={card} size={size} opens={opens} servers={servers} /> : null;
  }

  switch (card.kind) {
    case 'needs':
      return <NeedsSection {...label} opens={opens} />;
    case 'events':
      return <EventsSection {...label} opens={opens} size={size} />;
    case 'calendar':
      return <CalendarSection {...label} size={size} />;
    case 'working':
      return <WorkingSection {...label} opens={opens} />;
    case 'todos':
      return <TodosSection {...label} opens={opens} />;
    case 'clock':
      return <ClockCard size={size} />;
    case 'camera':
      return <CameraSlot card={card} size={size} tab={tab} onView={onView} />;
    default:
      return <EntityCard card={card} size={size} onView={onView} tab={tab} />;
  }
};

export const ScreenGrid = ({
  cards,
  chips,
  center,
  tab,
  onView,
}: {
  cards: readonly FrameCard[];
  chips: boolean;
  center: boolean;
  tab: string;
  onView: (view: View) => void;
}) => {
  const weather = useModule(
    loadWeather,
    cards.some(({ kind }) => WEATHER.has(kind)),
  );

  const servers = useModule(
    loadServers,
    cards.some(({ kind }) => SERVERS.has(kind)),
  );

  return (
    <div
      className={chips ? 'frame-grid has-chips' : 'frame-grid'}
      style={center ? centered(cards, chips) : undefined}
    >
      {!cards.length && (
        <p className="screen-empty">No cards yet. Add some in Visor, Settings, Frame.</p>
      )}
      {cards.map((card) => {
        const fit = fitted(card, true);
        const place = chips ? { ...fit, cell: CHIPS_CELL } : fit;
        const cell = chips ? { ...fit, y: fit.y - 1 } : fit;

        return (
          <div key={card.id} className="grid-cell" style={gridArea(cell)}>
            <ScreenCard
              card={card}
              size={place}
              tab={tab}
              onView={onView}
              weather={weather}
              servers={servers}
            />
          </div>
        );
      })}
    </div>
  );
};
