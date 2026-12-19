import { USAGE_RANGE_DAYS, USAGE_RANGES } from '@visor/shared/models/usage-history';
import type { UsageRange } from '@visor/shared/models/usage-history';
import { Segment } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { RadioGroup } from 'react-aria-components';

type RangePickerProps = { value: UsageRange; onChange: (range: UsageRange) => void };

export const RangePicker: FC<RangePickerProps> = ({ value, onChange }) => (
  <RadioGroup
    aria-label="Range"
    orientation="horizontal"
    value={value}
    onChange={(chosen) => {
      const range = USAGE_RANGES.find((item) => item === chosen);

      if (range) onChange(range);
    }}
  >
    <div className="segmented">
      {USAGE_RANGES.map((range) => (
        <Segment key={range} value={range}>
          {USAGE_RANGE_DAYS[range]} days
        </Segment>
      ))}
    </div>
  </RadioGroup>
);
