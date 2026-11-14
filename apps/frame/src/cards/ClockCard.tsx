import type { CardSize } from '@visor/shared/frame-cards';

import { useMinute } from '../time/clock';
import { clockText, dateText, shortDateText } from '../time/format';

/** The time and date, the time as large as the card allows; a narrow card says the date short. */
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
