import type { ServerRange } from '@visor/shared/integrations/beszel';
import { formatRate } from '@visor/shared/integrations/beszel-format';
import type { ServerSystem } from '@visor/shared/integrations/beszel-system';
import { Segment } from '@visor/ui/controls';
import type { FC } from 'react';
import { RadioGroup } from 'react-aria-components';

import { RANGE_LABELS } from './text';

type RangePickerProps = {
  ranges: readonly ServerRange[];
  value: ServerRange;
  onChange: (range: ServerRange) => void;
};

/** The span the charts cover, as the app's segmented control. */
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
          {RANGE_LABELS[range]}
        </Segment>
      ))}
    </div>
  </RadioGroup>
);

/** Network both ways, as the card's foot and the frame read it. */
export const NetworkRate: FC<{ network: NonNullable<ServerSystem['network']> }> = ({ network }) => (
  <span className="server-network">
    <span aria-hidden="true">↓</span>
    <span className="sr-only">Received</span> {formatRate(network.recv)}
    <span aria-hidden="true">↑</span>
    <span className="sr-only">Sent</span> {formatRate(network.sent)}
  </span>
);
