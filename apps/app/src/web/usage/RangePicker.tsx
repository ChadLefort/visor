import { USAGE_RANGE_DAYS, USAGE_RANGES } from '@visor/shared/models/usage-history';
import type { UsageRange } from '@visor/shared/models/usage-history';
import { Segmented } from '@visor/ui/controls/Segmented';
import type { FC } from 'react';

const OPTIONS = USAGE_RANGES.map((id) => ({ id, label: `${USAGE_RANGE_DAYS[id]} days` }));

type RangePickerProps = { value: UsageRange; onChange: (range: UsageRange) => void };

export const RangePicker: FC<RangePickerProps> = ({ value, onChange }) => (
  <Segmented aria-label="Range" options={OPTIONS} value={value} onChange={onChange} />
);
