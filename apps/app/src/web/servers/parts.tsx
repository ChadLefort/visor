import type { ServerRange } from '@visor/shared/integrations/beszel';
import { SERVER_RANGE_LABELS } from '@visor/shared/integrations/beszel';
import { formatRate } from '@visor/shared/integrations/beszel-format';
import type { ServerSystem } from '@visor/shared/integrations/beszel-system';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { RadioGroup } from 'react-aria-components';

type RangePickerProps = {
  ranges: readonly ServerRange[];
  value: ServerRange;
  onChange: (range: ServerRange) => void;
};

export const RangePicker: FC<RangePickerProps> = ({ ranges, value, onChange }) => (
  <RadioGroup
    aria-label="Range"
    orientation="horizontal"
    value={value}
    onChange={(chosen) => {
      const range = ranges.find((item) => item === chosen);

      if (range) onChange(range);
    }}
  >
    <div className="segmented">
      {ranges.map((range) => (
        <Segment key={range} value={range}>
          {SERVER_RANGE_LABELS[range]}
        </Segment>
      ))}
    </div>
  </RadioGroup>
);

export const NetworkRate: FC<{ network: NonNullable<ServerSystem['network']> }> = ({ network }) => (
  <span className="server-network">
    <span aria-hidden="true">↓</span>
    <span className="sr-only">Received</span> {formatRate(network.recv)}
    <span aria-hidden="true">↑</span>
    <span className="sr-only">Sent</span> {formatRate(network.sent)}
  </span>
);
