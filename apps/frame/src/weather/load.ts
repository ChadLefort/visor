// The Weather tab's code, split from the dashboard's: only a frame that shows it loads it early.
export const loadWeather = () => import('./WeatherCards');

export const loadWeatherDetail = () => import('./WeatherDetail');
