import { useFrame } from '../data/store';

export const useForecast = () => {
  const forecast = useFrame('weather');

  return forecast && (forecast.now || forecast.hourly.length || forecast.daily.length)
    ? forecast
    : undefined;
};
