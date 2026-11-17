import { Link } from '@tanstack/react-router';
import { weatherNowVariant } from '@visor/shared/frame-cards';
import { CloudOff } from 'lucide-react';
import { type FC, lazy, Suspense } from 'react';

import { ReadingBones } from './home-bones';
import { HOME_CARD_INFO } from './home-card-kinds';
import { inlineReading, roomIn, useHomeCardSize } from './home-card-size';
import { HomeCard, HomeEmpty } from './HomeCard';
import { degrees, useHomeWeather, weatherCondition } from './weather';

// The readings under a full card come with the forecast, which loads only for it.
const WeatherReadings = lazy(() =>
  import('./WeatherReadings').then((module) => ({ default: module.WeatherReadings })),
);

// The reading stacked: its temperature over what it's like, and the 12 px under it. Then the
// lines of readings, 4 px apart.
const READING = 36 + 4 + 21.7 + 12;
const LINE = 21.7 + 4;

const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/** Why a weather card has nothing to show, with where to set Home Assistant up. */
export const NoWeather: FC<{ connected: boolean }> = ({ connected }) => (
  <HomeEmpty
    icon={CloudOff}
    title="No weather"
    detail={
      connected ? (
        'Home Assistant has no weather to read.'
      ) : (
        <>
          Connect Home Assistant under <Link to="/bot/connectors">Bot, Connectors</Link>.
        </>
      )
    }
  />
);

/**
 * The weather now from Home Assistant, as much as its size has room for: the temperature, then what
 * it's like, then the readings under it. Without Home Assistant, or
 * without a weather entity there, the card stays and says so, as an empty card does.
 */
export const WeatherCard: FC<{ connected: boolean }> = ({ connected }) => {
  const { data, isPending } = useHomeWeather(connected);
  const size = useHomeCardSize();
  const { title, icon } = HOME_CARD_INFO.weather;
  const waiting = connected && isPending;

  if (waiting || !data)
    return (
      <HomeCard title={title} icon={icon} busy={waiting} reading>
        {waiting ? <ReadingBones /> : <NoWeather connected={connected} />}
      </HomeCard>
    );

  const { icon: Condition, words } = weatherCondition(data.condition);
  const variant = weatherNowVariant(size);
  const inline = inlineReading(size);

  return (
    <HomeCard title={title} icon={icon} reading>
      <div className="home-reading" data-inline={inline || undefined}>
        <span className="home-reading-lead">
          <Condition size={inline ? 20 : 32} aria-hidden="true" />
          <strong className="home-reading-value">{degrees(data.temperature)}</strong>
        </span>
        {(variant !== 'small' || inline) && <span>{capitalized(words)}</span>}
      </div>
      {variant === 'full' && (
        <Suspense>
          <WeatherReadings lines={Math.floor((roomIn(size) - READING + 4) / LINE)} />
        </Suspense>
      )}
    </HomeCard>
  );
};
