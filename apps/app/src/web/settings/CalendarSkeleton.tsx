import { CALENDAR_SOURCES } from '@visor/shared/calendar-sources';
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { useRememberedCount } from './remembered-counts';

type Source = (typeof CALENDAR_SOURCES)[number];

// What a source usually has: Visor's one calendar, a few from Home Assistant and two from Google.
const USUAL: Record<Source['id'], number> = { pi: 1, 'home-assistant': 4, google: 2 };

// A source's calendars while they load, in its group's own rows: its heading and switch when it
// can be hidden, and each calendar's color, icon, name and switch.
const GroupBones: FC<{ source: Source }> = ({ source }) => {
  const count = useRememberedCount(`calendars:${source.id}`, USUAL[source.id]);

  if (!count) return null;

  return (
    <section className="calendar-settings-group" {...skeleton(`Loading ${source.name} calendars`)}>
      {source.hideable && (
        <div className="calendar-settings-heading">
          <h3>{source.name}</h3>
          <Bone width={36} height={20} />
        </div>
      )}
      <ul>
        {range(count).map((index) => (
          <li
            key={index}
            className={source.styled ? 'calendar-settings-row' : undefined}
            style={wave(index)}
          >
            {source.styled && (
              <span className="calendar-style-picker">
                {range(2).map((part) => (
                  <span key={part} className="icon-button calendar-style-trigger">
                    <Bone width={18} height={18} className="bone-round" />
                  </span>
                ))}
              </span>
            )}
            <div className="switch">
              <span className="settings-switch-label">
                <strong>
                  <Bone width={lineWidth(index + 4)} />
                </strong>
                {source.writes === 'some' && (
                  <span>
                    <Bone width={lineWidth(index + 7)} />
                  </span>
                )}
              </span>
              <Bone width={36} height={20} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** Each source's calendars while they load, as many as it had last time. */
export const CalendarBones: FC = () =>
  CALENDAR_SOURCES.map((source) => <GroupBones key={source.id} source={source} />);
