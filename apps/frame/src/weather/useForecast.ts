import { useFrame } from '../data/store';

/** The weather section, once it holds anything to show. */
export const useForecast = () => {
  const forecast = useFrame('weather');

  return forecast && (forecast.now || forecast.hourly.length || forecast.daily.length)
    ? forecast
    : undefined;
};
