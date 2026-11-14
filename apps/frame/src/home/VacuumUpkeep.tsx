import type { FrameEntity } from '@visor/shared/frame';
import type { FrameVacuumPart, FrameVacuumUpkeep } from '@visor/shared/frame-vacuum';
import { type ReactNode, useEffect, useState } from 'react';

import { useMinute } from '../time/clock';
import { momentText } from '../time/moment';
import { Glyph } from '../ui/Glyph';
import { Icon } from '../ui/Icon';
import { OwnerIcon } from '../ui/OwnerIcon';
import { DetailHeader } from './DetailHeader';
import { Switch } from './LightDetail';
import {
  factText,
  factWants,
  fetchVacuumUpkeep,
  hoursSpan,
  lengthText,
  partDue,
  partText,
  totalText,
} from './upkeep';
import { useHeld } from './useHeld';
import { switchCall, useHomeCall } from './useHomeCall';
import { useThrottled } from './useThrottled';

import './upkeep.css';

const PART_ICONS: Record<FrameVacuumPart['kind'], ReactNode> = {
  // Lucide's paintbrush, drawn here since only this screen has it.
  brush: (
    <Glyph size={20}>
      <path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08" />
      <path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z" />
    </Glyph>
  ),
  filter: <OwnerIcon name="wind" size={20} />,
  sensor: <Icon name="locate" size={20} />,
  mop: <Icon name="droplet" size={20} />,
  other: <Icon name="gauge" size={20} />,
};

type Upkeep = { data?: FrameVacuumUpkeep; failed: boolean };

/**
 * The vacuum's upkeep from Visor: read when it opens, again after one of its settings changes and
 * whenever the vacuum's state does, as a clean ending adds to its history.
 */
const useUpkeep = (entity: FrameEntity) => {
  const [upkeep, setUpkeep] = useState<Upkeep>({ failed: false });
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    const abort = new AbortController();

    // One that fails keeps what showed before; with nothing yet, it says so and offers again.
    void fetchVacuumUpkeep(entity.id, abort.signal).then(
      (data) => setUpkeep({ data, failed: false }),
      () => {
        if (!abort.signal.aborted) setUpkeep((now) => ({ ...now, failed: true }));
      },
    );

    return () => abort.abort();
  }, [entity.id, entity.state, asked]);

  return { ...upkeep, again: () => setAsked((count) => count + 1) };
};

const Parts = ({ parts }: { parts: FrameVacuumPart[] }) => (
  <section className="upkeep-panel upkeep-parts" aria-labelledby="upkeep-parts">
    <h2 id="upkeep-parts">Parts</h2>
    <ul>
      {parts.map((part) => {
        const due = partDue(part);

        return (
          <li key={part.id} className={due ? 'is-due' : undefined}>
            {PART_ICONS[part.kind]}
            <span className="upkeep-part-name">{part.name}</span>
            {part.percent === undefined ? (
              <span className="upkeep-bar-space" />
            ) : (
              // What's left, drawn; the words beside it say it.
              <span className="upkeep-bar" aria-hidden="true">
                <span style={{ width: `${part.percent}%` }} />
              </span>
            )}
            <span className="upkeep-part-left">{partText(part)}</span>
          </li>
        );
      })}
    </ul>
  </section>
);

const Dock = ({ dock }: { dock: NonNullable<FrameVacuumUpkeep['dock']> }) => (
  <section className="upkeep-dock" aria-labelledby="upkeep-dock">
    <h2 id="upkeep-dock">At the dock</h2>
    <div className="upkeep-facts">
      {dock.map((fact) => (
        <div key={fact.id} className="upkeep-panel upkeep-fact">
          <span>{fact.name}</span>
          <strong className={factWants(fact) ? 'is-wanted' : undefined}>
            <Icon name={factWants(fact) ? 'close' : 'check'} size={20} />
            {factText(fact)}
          </strong>
        </div>
      ))}
    </div>
  </section>
);

const Errors = ({ errors }: { errors: string[] }) => (
  <section className="upkeep-panel upkeep-errors" aria-labelledby="upkeep-errors">
    <h2 id="upkeep-errors">Errors</h2>
    {errors.length ? (
      errors.map((error) => (
        <p key={error} className="is-wanted">
          <Icon name="close" size={20} />
          {error}
        </p>
      ))
    ) : (
      <p>
        <Icon name="check" size={20} />
        None right now
      </p>
    )}
  </section>
);

/** Do Not Disturb and its voice, set on its own switch and number through Home Assistant. */
const Settings = ({
  entity,
  upkeep,
  onChanged,
}: {
  entity: FrameEntity;
  upkeep: FrameVacuumUpkeep;
  onChanged: () => void;
}) => {
  const { send } = useHomeCall(entity);
  const { quiet, volume } = upkeep;
  // What the owner just set, shown until Visor's upkeep says something else.
  const dnd = useHeld(quiet?.on);
  const level = useHeld(volume?.value);

  const call = (call: Parameters<typeof send>[0], settle: (ok: boolean) => boolean) =>
    void send(call).then((ok) => {
      settle(ok);
      onChanged();
    });

  const volumeSend = useThrottled((value: number) =>
    call(
      { entity: entity.id, service: 'set_value', data: { part: volume?.id ?? '', value } },
      level.hold(value),
    ),
  );

  if (!quiet && !volume) return null;

  const on = dnd.value ?? false;
  const shownLevel = level.value ?? 0;

  return (
    <section className="upkeep-panel upkeep-settings" aria-label="Settings">
      {quiet ? (
        <div className="upkeep-setting">
          <OwnerIcon name="moon" size={22} />
          <span className="upkeep-setting-name">
            Do Not Disturb
            {quiet.from && quiet.to ? <small>{hoursSpan(quiet.from, quiet.to)}</small> : null}
          </span>
          <Switch
            on={on}
            label="Do Not Disturb"
            onToggle={() => call(switchCall(entity.id, !on, { part: quiet.id }), dnd.hold(!on))}
          />
        </div>
      ) : null}
      {volume ? (
        <label className="upkeep-setting">
          <Icon name="speaker" size={22} />
          <span className="upkeep-setting-name">Voice</span>
          <input
            type="range"
            className="upkeep-volume"
            min={volume.min}
            max={volume.max}
            step={volume.step}
            value={shownLevel}
            onChange={(event) => {
              const value = Number(event.target.value);

              level.hold(value);
              volumeSend.push(value);
            }}
            onPointerUp={volumeSend.flush}
          />
          <span className="upkeep-volume-value">{shownLevel}</span>
        </label>
      ) : null}
    </section>
  );
};

const History = ({ upkeep, now }: { upkeep: FrameVacuumUpkeep; now: number }) => {
  const { totals, cleans } = upkeep;

  if (!totals && !cleans) return null;

  const stats = [
    totals?.cleans === undefined ? undefined : [totalText(totals.cleans), 'cleans'],
    totals?.hours === undefined ? undefined : [`${totalText(totals.hours)} h`, 'cleaning'],
    totals?.area === undefined ? undefined : [totalText(totals.area, totals.areaUnit), 'covered'],
  ].filter((stat) => stat !== undefined);

  return (
    <section className="upkeep-panel upkeep-history" aria-labelledby="upkeep-history">
      <h2 id="upkeep-history">History</h2>
      {stats.length ? (
        <dl className="upkeep-totals">
          {stats.map(([value, label]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <ul>
        {cleans?.map((clean) => (
          <li key={clean.at}>
            <span>{momentText(new Date(clean.at), new Date(now), true)}</span>
            <span className="upkeep-length">{lengthText(clean.minutes)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};

/**
 * A vacuum's upkeep and history, from its screen: its parts from its consumable sensors, what's
 * at the dock, its errors, Do Not Disturb and its voice, and its totals and last cleans. Each part
 * shows only when the vacuum reports it.
 */
export const VacuumUpkeep = ({ entity, onBack }: { entity: FrameEntity; onBack: () => void }) => {
  const { data, failed, again } = useUpkeep(entity);
  const now = useMinute();
  const empty = data !== undefined && !Object.keys(data).length;

  return (
    <div className="detail">
      <DetailHeader
        title={entity.name}
        subtitle="Upkeep and history"
        back={`Back to ${entity.name}`}
        onBack={onBack}
      />
      <div className="detail-body upkeep">
        {!data && failed ? (
          <div className="upkeep-missing" role="status">
            <p>Couldn't read its upkeep.</p>
            <button type="button" className="card-action" onClick={again}>
              Try again
            </button>
          </div>
        ) : null}
        {empty ? (
          <p className="upkeep-missing" role="status">
            {entity.name} doesn't report its parts or history.
          </p>
        ) : null}
        {data && !empty ? (
          <>
            <div className="upkeep-column">
              {data.parts ? <Parts parts={data.parts} /> : null}
              {data.dock ? <Dock dock={data.dock} /> : null}
              {data.errors ? <Errors errors={data.errors} /> : null}
            </div>
            <div className="upkeep-column">
              <Settings entity={entity} upkeep={data} onChanged={again} />
              <History upkeep={data} now={now} />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};
