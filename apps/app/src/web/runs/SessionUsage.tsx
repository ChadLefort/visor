import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { modelReference } from '@visor/shared/models/model-options';
import type { CacheMisses, SessionUsage as Usage } from '@visor/shared/models/session-usage';
import { formatTokens } from '@visor/shared/models/usage-labels';
import { call } from '@visor/ui/api';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Brain,
  ChevronRight,
  CircleDollarSign,
  Cpu,
  DatabaseZap,
  Gauge,
  HardDriveUpload,
  Zap,
  ZapOff,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FC } from 'react';
import { Meter } from 'react-aria-components';

import { conversation, keyed } from '~/web/data/conversations';

import { usageColor } from './statusline/color';

const MINUTE = 60_000;

const cacheMissesKey = (key: string, running: boolean) => ['cache-misses', key, running] as const;

// Reading them scans the transcript, so a running session asks once a minute, not every response.
const useCacheMisses = ({ key, status }: ConversationSnapshot['ticket']) => {
  const running = status === 'running';

  return useQuery({
    queryKey: cacheMissesKey(key, running),
    queryFn: ({ signal }) =>
      call(conversation['cache-misses'].$get(keyed(key), { init: { signal } })),
    refetchInterval: running ? MINUTE : false,
    placeholderData: keepPreviousData,
    retry: false,
  }).data;
};

type RowProps = { icon: LucideIcon; label: string; value: string; title?: string };

const Row: FC<RowProps> = ({ icon: Icon, label, value, title }) => (
  <div className="session-row">
    <Icon size={15} aria-hidden="true" />
    <span>{label}</span>
    <strong className="mono" title={title}>
      {value}
    </strong>
  </div>
);

const TokenRow: FC<{ icon: LucideIcon; label: string; tokens: number }> = ({
  icon,
  label,
  tokens,
}) => (
  <Row icon={icon} label={label} value={formatTokens(tokens)} title={tokens.toLocaleString()} />
);

type StatProps = { icon: LucideIcon; label: string; value: string; note?: string };

const Stat: FC<StatProps> = ({ icon: Icon, label, value, note }) => (
  <div className="session-stat">
    <span>
      <Icon size={15} aria-hidden="true" />
      {label}
    </span>
    <strong className="mono">{value}</strong>
    {note && <small>{note}</small>}
  </div>
);

const SessionContext: FC<{ context: ConversationSnapshot['agent']['context'] }> = ({ context }) => {
  const { tokens, window } = context;

  if (tokens === null) return null;

  if (!window) return <TokenRow icon={Gauge} label="Context" tokens={tokens} />;

  const percent = Math.round((tokens / window) * 100);

  return (
    <Meter
      className="session-meter"
      style={{ color: usageColor(percent) }}
      value={percent}
      aria-label="Context used"
    >
      <Row
        icon={Gauge}
        label="Context"
        value={`${formatTokens(tokens)} of ${formatTokens(window)} · ${percent}%`}
      />
      <div className="session-meter-track" aria-hidden="true">
        <span style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
    </Meter>
  );
};

const SessionCache: FC<{ usage: Usage; misses?: CacheMisses }> = ({ usage, misses }) => (
  <>
    <TokenRow icon={DatabaseZap} label="Cache read" tokens={usage.cacheRead} />
    <TokenRow icon={HardDriveUpload} label="Cache write" tokens={usage.cacheWrite} />
    {/* A provider that never reads the cache misses every response, which says nothing. */}
    {misses && usage.cacheRead > 0 && (
      <Row
        icon={ZapOff}
        label="Cache misses"
        value={misses.count ? `${misses.count} · ${misses.costLabel}` : '0'}
        title="Responses that sent most of the prompt again, and what they cost"
      />
    )}
  </>
);

const SessionModels: FC<{ models: Usage['models'] }> = ({ models }) =>
  models.length > 1 && (
    <ul className="session-models" aria-label="Usage by model">
      {models.map((model) => (
        <li key={modelReference(model.provider, model.modelId)}>
          <ProviderIcon provider={model.provider} size={15} />
          <span title={model.modelId}>{model.modelId}</span>
          <strong className="mono">
            {formatTokens(model.tokens)} · {model.costLabel}
          </strong>
        </li>
      ))}
    </ul>
  );

const SessionStats: FC<{ usage: Usage }> = ({ usage }) => (
  <div className="session-stats">
    <Stat icon={CircleDollarSign} label="Cost" value={usage.costLabel} note="At API prices" />
    {usage.cacheHitPercent !== undefined && (
      <Stat
        icon={Zap}
        label="Cache hits"
        value={`${usage.cacheHitPercent}%`}
        note="Of what was sent"
      />
    )}
  </div>
);

const SessionTokens: FC<{ usage: Usage; misses?: CacheMisses }> = ({ usage, misses }) => (
  <div className="session-rows">
    <TokenRow icon={ArrowDownToLine} label="Input" tokens={usage.input} />
    <TokenRow icon={ArrowUpFromLine} label="Output" tokens={usage.output} />
    {usage.reasoning !== undefined && (
      <TokenRow icon={Brain} label="Thinking" tokens={usage.reasoning} />
    )}
    <SessionCache usage={usage} misses={misses} />
  </div>
);

type SessionUsageProps = {
  usage: Usage;
  ticket: ConversationSnapshot['ticket'];
  context: ConversationSnapshot['agent']['context'];
};

export const SessionUsage: FC<SessionUsageProps> = ({ usage, ticket, context }) => {
  const misses = useCacheMisses(ticket);

  return (
    <details className="context-section context-disclosure" open data-details-section="session">
      <summary className="section-title">
        <Cpu size={15} />
        <h2>Session</h2>
        <ChevronRight size={14} />
      </summary>
      <SessionStats usage={usage} />
      <SessionContext context={context} />
      <SessionTokens usage={usage} misses={misses} />
      <SessionModels models={usage.models} />
    </details>
  );
};
