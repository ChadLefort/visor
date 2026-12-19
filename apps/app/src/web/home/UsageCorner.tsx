import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { HomeUsageCorner } from '@visor/shared/home/home-cards';
import { primaryLimit, usageAccountLabel } from '@visor/shared/models/provider-usage';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { formatPercent, limitReset } from '~/web/runs/statusline/account-limit-format';
import { AccountLimit } from '~/web/runs/statusline/AccountLimits';
import { usageColor } from '~/web/runs/statusline/color';
import { Ring } from '~/web/runs/statusline/RingPills';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { useNow } from '~/web/shared/useNow';
import { usageQuery } from '~/web/usage/usage-query';
import { shown, signedIn, successLimits } from '~/web/usage/usage-reading';

const useTightestLimits = () => {
  const usage = useQuery(usageQuery);
  const providers = usage.data?.filter(shown) ?? [];

  const rows = providers
    .flatMap((item) => {
      const limit = primaryLimit(successLimits(item));

      return item.providerId && limit ? [{ provider: item.providerId, limit, item }] : [];
    })
    .toSorted((a, b) => b.limit.percentage - a.limit.percentage);

  const reading =
    usage.isPending ||
    (!rows.length && Boolean(usage.data?.some((item) => item.state === 'loading')));

  return { usage, rows, reading, signedIn: Boolean(usage.data?.some(signedIn)) };
};

type Tightest = ReturnType<typeof useTightestLimits>;

type Row = Tightest['rows'][number];

const rowLabel = ({ provider, limit }: Row) =>
  `${usageAccountLabel(provider)} ${windowLabel(limit.label)} ${formatPercent(limit.percentage)}% used`;

const ProviderLimits: FC<{ usage: ProviderUsageSnapshot; now: number }> = ({ usage, now }) =>
  usage.providerId && usage.account ? (
    <section className="home-usage-provider">
      <h3>
        <ProviderIcon provider={usage.providerId} size={16} />
        {usageAccountLabel(usage.providerId)}
      </h3>
      <AccountLimit account={usage.account} globalStale={Boolean(usage.stale)} now={now} />
    </section>
  ) : null;

const LimitBones: FC = () => (
  <div className="limits-dialog home-usage-limits" {...skeleton('Reading usage')}>
    {[0, 1].map((index) => (
      <section key={index} className="home-usage-provider">
        <Bone width="7em" />
        <Bone width="100%" height={12} />
      </section>
    ))}
  </div>
);

const Limits: FC<{ tightest: Tightest }> = ({ tightest }) => {
  const { usage, rows, reading } = tightest;
  const now = useNow(5000);

  if (reading) return <LimitBones />;

  if (usage.error) return <QueryErrorNotice query={usage} />;

  if (!rows.length) {
    return (
      <p className="home-usage-empty">
        {tightest.signedIn ? (
          'No account reports its limits yet.'
        ) : (
          <>
            No model account is signed in.{' '}
            <Link to="/settings/$section" params={{ section: 'providers' }}>
              Sign in under Providers
            </Link>
          </>
        )}
      </p>
    );
  }

  return (
    <div className="limits-dialog home-usage-limits">
      {rows.map((row) => (
        <ProviderLimits key={row.provider} usage={row.item} now={now} />
      ))}
    </div>
  );
};

export const UsageCorner: FC<{ corner: Exclude<HomeUsageCorner, 'off'> }> = ({ corner }) => {
  const tightest = useTightestLimits();
  const top = tightest.rows[0];
  const percent = top?.limit.percentage ?? null;

  return (
    <DialogTrigger>
      <TooltipTrigger>
        <Button
          className="home-usage"
          data-corner={corner}
          aria-label={top ? `Usage: ${rowLabel(top)}` : 'Usage'}
          style={{ color: usageColor(percent) }}
        >
          <Ring percent={percent} size={34} />
          <span className="home-usage-percent" aria-hidden="true">
            {percent === null ? '' : Math.round(percent)}
          </span>
        </Button>
        <Tooltip placement="bottom">
          {top ? `${usageAccountLabel(top.provider)} · ${limitReset(top.limit)}` : 'Usage'}
        </Tooltip>
      </TooltipTrigger>
      <ResponsivePopover
        title="Account limits"
        className="popover home-usage-popover"
        placement={corner === 'top-left' ? 'bottom start' : 'bottom end'}
      >
        <Limits tightest={tightest} />
        <Link to="/usage" className="button button-quiet home-usage-open">
          Open Usage
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </ResponsivePopover>
    </DialogTrigger>
  );
};
