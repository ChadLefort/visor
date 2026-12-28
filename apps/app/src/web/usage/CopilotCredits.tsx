import type { CopilotCredits as Credits } from '@visor/shared/models/copilot-credits';
import { formatUsageAmount } from '@visor/shared/models/provider-usage';
import type { FC } from 'react';

import { toneAt } from './tones';
import { DailyChart } from './UsageCharts';

export const CopilotCredits: FC<{ credits: Credits }> = ({ credits }) => (
  <>
    {credits.models.length > 0 && (
      <DailyChart
        title="Your Copilot credits"
        summary={`Your Copilot credits by model over ${credits.days.length} days`}
        days={credits.days}
        look="bars"
        height={180}
        format={formatUsageAmount}
        series={credits.models.map(({ name, daily }, index) => ({
          name,
          tone: toneAt(index),
          values: daily,
        }))}
      />
    )}
    {credits.note && <p className="usage-note">{credits.note}</p>}
  </>
);
