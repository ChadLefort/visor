import { ShieldCheck } from 'lucide-react';
import type { FC } from 'react';

import { useDashboard } from '@/web/data/dashboard';

import { useShownHomeCards } from './home-layout';
import {
  rememberSummaryLines,
  useHomeShape,
  useRememberNoSummary,
  useRememberWeather,
} from './home-shape';
import { useHomeSources } from './home-sources';
import { HomeCardView } from './HomeCardView';
import { HomeGrid } from './HomeGrid';
import { HomeSkeleton, SummaryBones, WeatherBone } from './HomeSkeleton';
import { useHomeWeather, weatherCondition } from './weather';
import './assets/home.css';

const Weather: FC<{ connected: boolean }> = ({ connected }) => {
  const { data, isPending } = useHomeWeather(connected);
  const reading = connected && isPending;
  const remembered = useHomeShape().weather;

  useRememberWeather(reading ? undefined : Boolean(connected && data));

  // While it reads, it holds the line only if the weather showed last time.
  if (reading) return remembered ? <WeatherBone /> : null;

  // Without Home Assistant, or a weather entity, it takes no room.
  if (!connected || !data) return null;

  const { icon: Icon, words } = weatherCondition(data.condition);

  return (
    <p className="home-weather">
      <Icon size={18} aria-hidden="true" />
      {Math.round(data.temperature)}° and {words}
    </p>
  );
};

type SummaryProps = {
  needs: number;
  next?: string;
  /** What needs the owner or their calendars are still coming, so it can't say yet. */
  loading: boolean;
};

const Summary: FC<SummaryProps> = ({ needs, next, loading }) => {
  const parts = [
    needs > 0 && `${needs} ${needs === 1 ? 'thing needs' : 'things need'} you.`,
    next && `Your next meeting is at ${next}.`,
  ].filter(Boolean);

  useRememberNoSummary(!loading && !parts.length);

  // With nothing to say yet, it holds the lines it last took until everything has come in.
  if (!parts.length && loading) return <SummaryBones />;

  // With nothing to say, it takes no room.
  if (!parts.length) return null;

  return (
    <p ref={rememberSummaryLines} className="home-summary">
      {needs > 0 && <ShieldCheck size={18} aria-hidden="true" />}
      {parts.join(' ')}
    </p>
  );
};

/**
 * Under the new chat's greeting: the weather from Home Assistant, a line on the day, and the cards
 * the owner picked in Customize Home, in their places on Home's grid. A line with nothing to say
 * takes no room, and the skeleton holds the lines and stacked cards' heights Home last showed, so
 * a visit like the last one doesn't jump; Today and Todos follow their views being turned off.
 */
export const HomeOverview: FC = () => {
  const { data, isPending } = useDashboard();
  const sources = useHomeSources(data);
  const { needs, today } = sources;
  const { shown, hidden } = useShownHomeCards();

  // Until the dashboard arrives the cards would say there's nothing, so they hold their places.
  if (isPending) return <HomeSkeleton cards={shown} hidden={hidden} />;

  if (!data) return null;

  return (
    <>
      <Weather connected={data.homeAssistant?.connected === true} />
      <Summary
        needs={needs.all.length}
        next={today.next?.label}
        loading={needs.loading || today.loading}
      />
      <HomeGrid cards={shown} hiddenCards={hidden} remember>
        {(card, size) => (
          <HomeCardView key={card.id} card={card} size={size} dashboard={data} sources={sources} />
        )}
      </HomeGrid>
    </>
  );
};
