import { getUsageColor } from '@visor/cli-shared/features/ai-usage/formatting';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import type { ProviderUsageShownAccount } from '@visor/shared/models/provider-usage';
import { usageStaleLabel, windowLabel } from '@visor/shared/models/usage-labels';

import { USAGE_WIDTH, UsageMeter } from './UsageMeter';
import { useClosingKeys } from './useClosingKeys';

type LimitProps = { limit: ProviderUsageShownAccount['limits'][number] };

const Limit = ({ limit }: LimitProps) => {
  const hex = useHex();
  const { percentage, resetText, amountLabel } = limit;

  return (
    <UsageMeter
      name={windowLabel(limit.label)}
      percent={percentage}
      color={getUsageColor(hex, percentage)}
      note={[resetText, amountLabel].filter(Boolean).join(' · ')}
    />
  );
};

export const UsagePanel = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  const hex = useHex();
  const usage = snapshot.agent.providerUsage;
  const limits = usage?.account?.limits ?? [];

  const missing =
    usage?.state === 'loading' ? 'Reading the limits...' : 'This account reports no limits.';

  useClosingKeys();

  return (
    <Popup
      title="Usage"
      about={usage?.providerId ? usageAccountLabel(usage.providerId) : undefined}
      width={USAGE_WIDTH}
    >
      <box flexDirection="column" gap={1} paddingTop={1} flexShrink={0}>
        {!limits.length && <text fg={hex.muted}>{missing}</text>}
        {limits.map((limit, index) => (
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Limits keep their order, and their labels can repeat.
          <Limit key={`${limit.label} ${index}`} limit={limit} />
        ))}
        {usage?.stale && limits.length > 0 && (
          <text fg={hex.warn} wrapMode="word">
            {`${usageStaleLabel(usage.observedAt)}.`}
          </text>
        )}
      </box>
    </Popup>
  );
};
