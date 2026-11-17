import { CloudOff } from 'lucide-react';
import type { FC } from 'react';

import { HOME_CARD_INFO } from './home-card-kinds';
import { HomeCard, HomeEmpty } from './HomeCard';
import { ReadingBones } from './HomeSkeleton';
import { useHomeWeather, weatherCondition } from './weather';

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * The weather now from Home Assistant. Without it, or without a weather entity there, the card stays
 * and says so, as an empty card does.
 */
export const WeatherCard: FC<{ connected: boolean }> = ({ connected }) => {
  const { data, isPending } = useHomeWeather(connected);
  const { title, icon } = HOME_CARD_INFO.weather;
  const waiting = connected && isPending;

  if (waiting || !data)
    return (
      <HomeCard title={title} icon={icon} busy={waiting}>
        {waiting ? (
          <ReadingBones />
        ) : (
          <HomeEmpty
            icon={CloudOff}
            title="No weather"
            detail={
              connected
                ? 'Home Assistant has no weather to read.'
                : 'Connect Home Assistant under Bot, Connectors.'
            }
          />
        )}
      </HomeCard>
    );

  const { icon: Condition, words } = weatherCondition(data.condition);

  return (
    <HomeCard title={title} icon={icon}>
      <div className="home-reading">
        <Condition size={40} aria-hidden="true" />
        <strong className="home-reading-value">{Math.round(data.temperature)}°</strong>
        <span>{capitalized(words)}</span>
      </div>
    </HomeCard>
  );
};
