import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { contextPercent } from '@visor/shared/chats/context-usage';
import type { ContextSnapshot, ConversationSnapshot } from '@visor/shared/chats/conversation';
import { modelReference } from '@visor/shared/models/model-options';
import type { CacheMisses, SessionUsage as Usage } from '@visor/shared/models/session-usage';
import { formatTokens } from '@visor/shared/models/usage-labels';
import { call } from '@visor/ui/api';
import { SegmentedMeter } from '@visor/ui/feedback/SegmentedBar';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { ChevronUp } from 'lucide-react';
import type { FC } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';
import { useStore } from 'zustand';

import { conversation, keyed } from '~/web/data/conversations';
import { choose, preferences } from '~/web/preferences/store';
import { contextColor } from '~/web/runs/statusline/color';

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

type RowProps = { label: string; value: string; title?: string };

const Row: FC<RowProps> = ({ label, value, title }) => (
  <div className="usage-row">
    <span>{label}</span>
    <strong className="mono" title={title}>
      {value}
    </strong>
  </div>
);

const TokenRow: FC<{ label: string; tokens: number }> = ({ label, tokens }) => (
  <Row label={label} value={formatTokens(tokens)} title={tokens.toLocaleString()} />
);

const Stat: FC<RowProps> = ({ label, value, title }) => (
  <span className="usage-stat" title={title}>
    <span>{label}</span>
    <strong>{value}</strong>
  </span>
);

const contextRow = ({ tokens, window }: ContextSnapshot) => {
  if (tokens === null) return undefined;

  return window ? `${formatTokens(tokens)} of ${formatTokens(window)}` : formatTokens(tokens);
};

type UsageProps = { usage: Usage; context: ContextSnapshot };

const Tokens: FC<UsageProps & { misses?: CacheMisses }> = ({ usage, context, misses }) => {
  const used = contextRow(context);

  return (
    <>
      {used && <Row label="Context" value={used} />}
      <TokenRow label="Input" tokens={usage.input} />
      <TokenRow label="Output" tokens={usage.output} />
      {usage.reasoning !== undefined && <TokenRow label="Thinking" tokens={usage.reasoning} />}
      <TokenRow label="Cache read" tokens={usage.cacheRead} />
      <TokenRow label="Cache write" tokens={usage.cacheWrite} />
      {/* A provider that never reads the cache misses every response, which says nothing. */}
      {misses && usage.cacheRead > 0 && (
        <Row
          label="Cache misses"
          value={misses.count ? `${misses.count} · ${misses.costLabel}` : '0'}
          title="Responses that sent most of the prompt again, and what they cost"
        />
      )}
    </>
  );
};

const Models: FC<Pick<Usage, 'models'>> = ({ models }) =>
  models.length > 1 && (
    <ul className="usage-models" aria-label="Usage by model">
      {models.map((model) => (
        <li key={modelReference(model.provider, model.modelId)} className="usage-row">
          <ProviderIcon provider={model.provider} size={15} />
          <span title={model.modelId}>{model.modelId}</span>
          <strong className="mono">
            {formatTokens(model.tokens)} · {model.costLabel}
          </strong>
        </li>
      ))}
    </ul>
  );

const ITEM = 'usage';

type UsageStripProps = UsageProps & { ticket: ConversationSnapshot['ticket'] };

export const UsageStrip: FC<UsageStripProps> = ({ usage, ticket, context }) => {
  const misses = useCacheMisses(ticket);
  const open = useStore(preferences, ({ progress }) => progress[ITEM] ?? false);
  const percent = contextPercent(context);

  return (
    <section className="usage-strip" aria-label="Session usage">
      <Disclosure isExpanded={open} onExpandedChange={(next) => choose('progress', ITEM, next)}>
        <Heading level={2}>
          <Button slot="trigger" className="usage-summary">
            <span className="sr-only">Session usage</span>
            <Stat label="Cost" value={usage.costLabel} title="At API prices" />
            {percent !== null && <Stat label="Context" value={`${Math.round(percent)}%`} />}
            {usage.cacheHitPercent !== undefined && (
              <Stat label="Cached" value={`${usage.cacheHitPercent}%`} title="Of what was sent" />
            )}
            <ChevronUp size={14} aria-hidden="true" />
          </Button>
        </Heading>
        {percent !== null && (
          <SegmentedMeter value={percent} color={contextColor(percent)} aria-label="Context used" />
        )}
        <DisclosurePanel>
          <div className="usage-rows">
            <Tokens usage={usage} context={context} misses={misses} />
            <Models models={usage.models} />
          </div>
        </DisclosurePanel>
      </Disclosure>
    </section>
  );
};
