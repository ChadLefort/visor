import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { HomeUsageCorner } from '@visor/shared/home/home-cards';
import { primaryLimit, usageAccountLabel } from '@visor/shared/models/provider-usage';
import { windowLabel } from '@visor/shared/models/usage-labels';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import type { FC } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { formatPercent, limitReset } from '~/web/runs/statusline/account-limit-format';
import { usageColor } from '~/web/runs/statusline/color';
import { Ring } from '~/web/runs/statusline/RingPills';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { usageQuery } from '~/web/usage/usage-query';
import { shown, signedIn, successLimits } from '~/web/usage/usage-reading';

const useTightestLimits = () => {
  const usage = useQuery(usageQuery);
  const providers = usage.data?.filter(shown) ?? [];

  const rows = providers
    .flatMap((item) => {
      const limit = primaryLimit(successLimits(item));

      return item.providerId && limit ? [{ provider: item.providerId, limit }] : [];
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

const LimitRow: FC<{ row: Row }> = ({ row }) => (
  <li className="home-usage-row">
    <span className="home-usage-ring" style={{ color: usageColor(row.limit.percentage) }}>
      <Ring percent={row.limit.percentage} size={24} />
    </span>
    <span className="home-usage-name">
      <strong>{usageAccountLabel(row.provider)}</strong>
      <span>
        {windowLabel(row.limit.label)} · {formatPercent(row.limit.percentage)}%
      </span>
    </span>
    <span className="home-usage-reset">{limitReset(row.limit)}</span>
  </li>
);

const RowBones: FC = () => (
  <ul className="home-usage-rows" {...skeleton('Reading usage')}>
    {[0, 1].map((index) => (
      <li key={index} className="home-usage-row">
        <Bone width={24} height={24} className="bone-round" />
        <span className="home-usage-name">
          <Bone width="6em" />
          <Bone width="8em" />
        </span>
      </li>
    ))}
  </ul>
);

const Limits: FC<{ tightest: Tightest }> = ({ tightest }) => {
  const { usage, rows, reading } = tightest;

  if (reading) return <RowBones />;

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
    <ul className="home-usage-rows">
      {rows.map((row) => (
        <LimitRow key={row.provider} row={row} />
      ))}
    </ul>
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
            {percent === null ? '' : formatPercent(percent)}
          </span>
        </Button>
        <Tooltip placement="bottom">
          {top ? `${usageAccountLabel(top.provider)} · ${limitReset(top.limit)}` : 'Usage'}
        </Tooltip>
      </TooltipTrigger>
      <ResponsivePopover
        title="Usage"
        className="popover home-usage-popover"
        placement={corner === 'top-left' ? 'bottom start' : 'bottom end'}
      >
        <Limits tightest={tightest} />
        <Link to="/usage" className="button button-quiet home-usage-open">
          Open Usage
        </Link>
      </ResponsivePopover>
    </DialogTrigger>
  );
};
