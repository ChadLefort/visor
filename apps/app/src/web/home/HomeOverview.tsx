import { ShieldCheck } from 'lucide-react';
import type { FC } from 'react';

import { useDashboard } from '~/web/data/dashboard';

import { useShownHomeCards } from './home-layout';
import { useQuietCards } from './home-quiet';
import {
  rememberSummaryLines,
  useHomeShape,
  useRememberNoSummary,
  useRememberWeather,
} from './home-shape';
import { useHomeSources } from './home-sources';
import { HomeCardView } from './HomeCardView';
import { HomeGrid } from './HomeGrid';
import { HomeInvite } from './HomeInvite';
import { HomeSkeleton, SummaryBones, WeatherBone } from './HomeSkeleton';
import { useHomeWeather, weatherCondition } from './weather';
import './assets/home.css';

const Weather: FC<{ connected: boolean }> = ({ connected }) => {
  const { data, isPending } = useHomeWeather(connected);
  const reading = connected && isPending;
  const remembered = useHomeShape().weather;

  useRememberWeather(reading ? undefined : Boolean(connected && data));

  if (reading) return remembered ? <WeatherBone /> : null;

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
  loading: boolean;
};

const Summary: FC<SummaryProps> = ({ needs, next, loading }) => {
  const { summary: lines } = useHomeShape();

  const parts = [
    needs > 0 && `${needs} ${needs === 1 ? 'thing needs' : 'things need'} you.`,
    next && `Your next meeting is at ${next}.`,
  ].filter(Boolean);

  useRememberNoSummary(!loading && !parts.length);

  if (!parts.length && loading) return <SummaryBones />;

  if (!parts.length) return null;

  return (
    <p
      ref={rememberSummaryLines}
      className="home-summary"
      style={loading ? { minHeight: `${lines}lh` } : undefined}
    >
      {needs > 0 && <ShieldCheck size={18} aria-hidden="true" />}
      {parts.join(' ')}
    </p>
  );
};

export const HomeOverview: FC = () => {
  const { data, isPending } = useDashboard();
  const sources = useHomeSources(data);
  const { needs, today } = sources;
  const { shown, hidden } = useShownHomeCards();
  const cards = { cards: shown, hidden, quiet: useQuietCards(shown, data, sources) };

  if (isPending) return <HomeSkeleton {...cards} />;

  if (!data) return null;

  return (
    <>
      <Weather connected={data.homeAssistant?.connected === true} />
      <Summary
        needs={needs.all.length}
        next={today.next?.label}
        loading={needs.loading || today.loading}
      />
      {data.home?.cards === undefined && <HomeInvite />}
      <HomeGrid {...cards}>
        {(card, size) => (
          <HomeCardView key={card.id} card={card} size={size} dashboard={data} sources={sources} />
        )}
      </HomeGrid>
    </>
  );
};
