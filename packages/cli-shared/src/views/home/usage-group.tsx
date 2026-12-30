import { headingOf, sharedSections } from '@visor/cli-shared/app/sections';
import { Line } from '@visor/cli-shared/components/Line';
import { ProgressBar } from '@visor/cli-shared/components/ProgressBar';
import { getUsageColor } from '@visor/cli-shared/features/ai-usage/formatting';
import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { useHex } from '@visor/cli-shared/theme/colors';
import { windowLabel } from '@visor/shared/models/usage-labels';

import { troubleText } from '../ai-usage/provider-rows';
import { providerStyle } from '../ai-usage/provider-style';
import { getVisibleUsageLimits, resetLabel } from '../ai-usage/usage-limits';
import { noUsageText } from '../ai-usage/useAiUsageQuery';
import type { AiUsageRead } from '../ai-usage/useAiUsageQuery';

const NAME = 18;
const BAR = 16;

const fullestLimit = (result: ProviderResult) =>
  getVisibleUsageLimits(result, false)
    .flatMap((limit) => (limit.percentage === null ? [] : [{ ...limit, used: limit.percentage }]))
    .toSorted((a, b) => b.used - a.used)[0];

const UsageLine = ({ result }: { result: ProviderResult }) => {
  const hex = useHex();
  const { icon, color } = providerStyle(result.family);
  const limit = fullestLimit(result);
  const failed = result.status === 'error';
  const idle = result.limits.length ? undefined : (result.detail ?? 'Active');

  return (
    <box flexDirection="row" gap={2} flexShrink={1}>
      <text flexShrink={0} width={NAME} wrapMode="none" truncate fg={hex.text}>
        <span fg={color}>{icon}</span>
        {`  ${result.name}`}
      </text>
      {limit && (
        <ProgressBar percentage={limit.used} width={BAR} color={getUsageColor(hex, limit.used)} />
      )}
      <Line fg={failed ? hex.error : hex.muted}>
        {limit
          ? [windowLabel(limit.label), resetLabel(limit)].filter(Boolean).join('  ')
          : failed
            ? troubleText(result)
            : idle}
      </Line>
    </box>
  );
};

export const usageGroup = (usage: AiUsageRead, open: () => void): RowGroup => {
  const signedIn = usage.results.filter(({ status }) => status !== 'not-configured');

  return {
    ...headingOf(sharedSections.usage),
    id: 'usage',
    says: signedIn.length ? undefined : { text: noUsageText(usage) },
    rows: signedIn.map((result): PageRow => ({
      id: result.id,
      gap: 1,
      start: <UsageLine result={result} />,
      run: open,
    })),
  };
};
