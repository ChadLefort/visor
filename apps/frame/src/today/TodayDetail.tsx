import { DetailHeader } from '../home/DetailHeader';
import { loadServerDetail } from '../servers/load';
import { useModule } from '../useModule';
import { loadWeatherDetail } from '../weather/load';
import { ChatDetail } from './ChatDetail';

import './details.css';

const WeatherScreen = ({ back, onBack }: { back: string; onBack: () => void }) => {
  const weather = useModule(loadWeatherDetail, true);

  return weather ? (
    <weather.WeatherDetail back={back} onBack={onBack} />
  ) : (
    <DetailHeader title="Weather" back={back} onBack={onBack} />
  );
};

const ServerScreen = ({ id, back, onBack }: { id: string; back: string; onBack: () => void }) => {
  const servers = useModule(loadServerDetail, true);

  return servers ? (
    <servers.ServerDetail id={id} back={back} onBack={onBack} />
  ) : (
    <DetailHeader title="Server" back={back} onBack={onBack} />
  );
};

/** A full screen a card opened: a chat's conversation, the weather or a server's charts. */
export const TodayDetail = ({
  detail,
  back,
  onBack,
}: {
  detail: { kind: 'chat' | 'weather' | 'server'; id: string };
  /** What the back button says: the tab it goes back to. */
  back: string;
  onBack: () => void;
}) => {
  if (detail.kind === 'chat') return <ChatDetail chat={detail.id} back={back} onBack={onBack} />;

  if (detail.kind === 'server') return <ServerScreen id={detail.id} back={back} onBack={onBack} />;

  return <WeatherScreen back={back} onBack={onBack} />;
};
