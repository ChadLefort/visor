import { ShieldCheck } from 'lucide-react';
import { type FC, useState } from 'react';

import { useDashboard } from '@/web/data/dashboard';
import { useRememberHeights } from '@/web/shared/remembered-heights';

import { useShownHomeCards } from './home-layout';
import { useHomeSources } from './home-sources';
import { HomeCardView } from './HomeCardView';
import { HomeSkeleton, WeatherBone } from './HomeSkeleton';
import { useHomeWeather, weatherCondition } from './weather';
import './assets/home.css';

const Weather: FC<{ connected: boolean }> = ({ connected }) => {
  const { data, isPending } = useHomeWeather(connected);

  if (connected && isPending) return <WeatherBone />;

  // Without Home Assistant, or a weather entity, it keeps the line its bone held: the skeleton
  // can't know which homes have weather, and nothing below should move up when it finds out.
  if (!connected || !data) return <p className="home-weather" aria-hidden="true" />;

  const { icon: Icon, words } = weatherCondition(data.condition);

  return (
    <p className="home-weather">
      <Icon size={18} aria-hidden="true" />
      {Math.round(data.temperature)}° and {words}
    </p>
  );
};

type SummaryProps = { needs: number; next?: string };

const Summary: FC<SummaryProps> = ({ needs, next }) => {
  const parts = [
    needs > 0 && `${needs} ${needs === 1 ? 'thing needs' : 'things need'} you.`,
    next && `Your next meeting is at ${next}.`,
  ].filter(Boolean);

  // With nothing to say, it keeps the line its bone held, so the cards don't move up.
  if (!parts.length) return <p className="home-summary" aria-hidden="true" />;

  return (
    <p className="home-summary">
      {needs > 0 && <ShieldCheck size={18} aria-hidden="true" />}
      {parts.join(' ')}
    </p>
  );
};

/**
 * Under the new chat's greeting: the weather from Home Assistant, a line on the day, and the cards
 * the owner picked in Customize Home, in their order and widths. The cards stay put with a quiet line
 * when empty, so the layout doesn't jump; Today and To-dos follow their views being turned off.
 */
export const HomeOverview: FC = () => {
  const { data, isPending } = useDashboard();
  const sources = useHomeSources(data);
  const { needs, today } = sources;
  const cards = useShownHomeCards();
  const [list, setList] = useState<HTMLDivElement | null>(null);

  // Each card's height once all of them have what they list, for the next visit's skeleton.
  useRememberHeights('home:cards', !needs.loading && !today.loading ? list : null);

  // Until the dashboard arrives the cards would say there's nothing, so they hold their places.
  if (isPending) return <HomeSkeleton cards={cards} />;

  if (!data) return null;

  return (
    <>
      <Weather connected={data.homeAssistant?.connected === true} />
      <Summary needs={needs.all.length} next={today.next?.label} />
      <div ref={setList} className="home-cards">
        {cards.map((card) => (
          <HomeCardView key={card.id} card={card} dashboard={data} sources={sources} />
        ))}
      </div>
    </>
  );
};
