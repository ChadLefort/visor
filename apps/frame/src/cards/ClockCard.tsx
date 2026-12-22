import { clockText } from '@visor/frame-shared/devices/format';
import type { CardSize } from '@visor/frame-shared/layout/cards';

import { useMinute } from '../time/clock';
import { dateText, shortDateText } from '../time/format';

export const ClockCard = ({ size }: { size: CardSize }) => {
  const minute = useMinute();
  const now = new Date(minute);

  return (
    <section className="card clock" aria-label="Clock">
      <div className="clock-time">{clockText(now)}</div>
      {size.h >= 2 && (
        <div className="clock-date">{size.w >= 4 ? dateText(now) : shortDateText(now)}</div>
      )}
    </section>
  );
};
