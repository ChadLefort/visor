import type { ServerRange } from '@visor/shared/integrations/beszel';
import { SERVER_RANGE_LABELS } from '@visor/shared/integrations/beszel';
import { formatRate } from '@visor/shared/integrations/beszel-format';
import type { ServerSystem } from '@visor/shared/integrations/beszel-system';
import { Segmented } from '@visor/ui/controls/Segmented';
import type { FC } from 'react';

type RangePickerProps = {
  ranges: readonly ServerRange[];
  value: ServerRange;
  onChange: (range: ServerRange) => void;
};

export const RangePicker: FC<RangePickerProps> = ({ ranges, value, onChange }) => (
  <Segmented
    aria-label="Range"
    options={ranges.map((id) => ({ id, label: SERVER_RANGE_LABELS[id] }))}
    value={value}
    onChange={onChange}
  />
);

export const NetworkRate: FC<{ network: NonNullable<ServerSystem['network']> }> = ({ network }) => (
  <span className="server-network">
    <span aria-hidden="true">↓</span>
    <span className="sr-only">Received</span> {formatRate(network.recv)}
    <span aria-hidden="true">↑</span>
    <span className="sr-only">Sent</span> {formatRate(network.sent)}
  </span>
);
