import {
  formatTemperature,
  SERVER_TEMP_STOPS,
  summarizeTemperatures,
  temperatureCeiling,
  temperatureTone,
} from '@visor/shared/integrations/beszel-format';
import type { ThermalSummary } from '@visor/shared/integrations/beszel-format';
import type { ServerSystem, ServerTemperature } from '@visor/shared/integrations/beszel-system';
import { SegmentedMeter } from '@visor/ui/feedback/SegmentedBar';
import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { LineChart } from './charts';
import { TONE_COLORS } from './tone-color';

const ThermalZone: FC<{ zone: ThermalSummary['zones'][number] }> = ({ zone }) => {
  const labelId = useId();
  const reading = formatTemperature(zone.peak);
  const tone = temperatureTone(zone.peak);

  return (
    <div className="server-thermal-zone" data-tone={tone}>
      <div className="server-thermal-head">
        <span id={labelId} className="server-thermal-name">
          {zone.name}
        </span>
        <span className="server-thermal-value mono" aria-hidden="true">
          {reading}
        </span>
      </div>
      <SegmentedMeter
        aria-labelledby={labelId}
        value={Math.min(100, Math.max(0, zone.peak))}
        valueLabel={zone.detail ? `${reading}, ${zone.detail}` : reading}
        color={TONE_COLORS[tone]}
      />
      {zone.detail && (
        <span className="server-thermal-detail" aria-hidden="true">
          {zone.detail}
        </span>
      )}
    </div>
  );
};

const ThermalZones: FC<{
  summary: ThermalSummary;
  sensors: readonly ServerTemperature[];
  expanded: boolean;
}> = ({ summary, sensors, expanded }) => (
  <div className="server-thermal-footer">
    <div className="server-thermal-zones" role="group" aria-label="Thermal zones">
      {summary.zones.map((zone) => (
        <ThermalZone key={zone.name} zone={zone} />
      ))}
    </div>
    {summary.grouped && expanded && (
      <ul className="server-thermal-all" aria-label="All temperature sensors">
        {sensors.map((sensor) => (
          <li key={sensor.name} className="server-thermal-sensor">
            <span>{sensor.name}</span>
            <strong className="mono" data-tone={temperatureTone(sensor.celsius)}>
              {formatTemperature(sensor.celsius)}
            </strong>
          </li>
        ))}
      </ul>
    )}
  </div>
);

const AllSensorsToggle: FC<{ total: number; expanded: boolean; onToggle: () => void }> = ({
  total,
  expanded,
  onToggle,
}) => (
  <Button className="text-button server-thermal-toggle" aria-expanded={expanded} onPress={onToggle}>
    All {total} sensors
    <ChevronDown size={14} aria-hidden="true" data-expanded={expanded || undefined} />
  </Button>
);

type TemperatureCardProps = {
  system: ServerSystem;
  values?: readonly number[];
  at: readonly number[];
  time: (at: number) => string;
  during: string;
};

export const TemperatureCard: FC<TemperatureCardProps> = ({ system, values, at, time, during }) => {
  const [expanded, setExpanded] = useState(false);
  const heading = useId();
  const sensors = system.temperatures ?? [];
  const summary = summarizeTemperatures(sensors);
  const hasSeries = Boolean(values?.length);

  if (!hasSeries && !summary.zones.length) return null;

  const latest = values?.at(-1) ?? sensors[0]?.celsius ?? 0;
  const current = system.temperature ?? latest;
  const tone = temperatureTone(current);

  const toggle = summary.grouped ? (
    <AllSensorsToggle
      total={summary.total}
      expanded={expanded}
      onToggle={() => setExpanded((was) => !was)}
    />
  ) : undefined;

  const footer = summary.zones.length ? (
    <ThermalZones summary={summary} sensors={sensors} expanded={expanded} />
  ) : undefined;

  if (values?.length) {
    return (
      <LineChart
        title="Temperature"
        now={formatTemperature(current)}
        nowTone={tone}
        at={at}
        series={[{ name: 'Temperature', tone: 'first', values }]}
        max={temperatureCeiling(values)}
        format={formatTemperature}
        time={time}
        summary={`Temperature over the ${during}, now ${formatTemperature(latest)}`}
        thermalStops={SERVER_TEMP_STOPS}
        headerAction={toggle}
        footer={footer}
      />
    );
  }

  return (
    <section className="server-chart" aria-labelledby={heading}>
      <header className="server-chart-header">
        <h2 id={heading}>Temperature</h2>
        <span className="server-chart-now" data-tone={tone}>
          {formatTemperature(current)}
        </span>
        {toggle}
      </header>
      {footer}
    </section>
  );
};
