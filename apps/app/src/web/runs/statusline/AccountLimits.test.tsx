/** @vitest-environment happy-dom */
import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { render } from '@testing-library/react';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';
import type { ProviderUsageAccount, ProviderUsageRead } from '@visor/shared/models/provider-usage';
import { Dialog } from 'react-aria-components';
import { renderToStaticMarkup } from 'react-dom/server';

import { forgetClocks } from '~/web/shared/useNow';

import { AccountLimits, AccountLimitsContent } from './AccountLimits';
import { limitsLabel } from './format';

const account: ProviderUsageAccount = {
  label: 'Codex',
  credentialSource: 'pi-oauth',
  status: 'success',
  observedAt: '2026-10-16T12:00:00.000Z',
  cacheAgeMs: 12_000,
  stale: true,
  limits: [
    {
      label: 'Five-hour window',
      kind: 'window',
      windowMinutes: 300,
      percentage: 0,
      percentageMeaning: 'used',
      resetLabel: '10-24 9:47 AM',
      resetAt: null,
    },
    {
      label: 'Weekly window',
      kind: 'window',
      windowMinutes: 10_080,
      percentage: 42.5,
      percentageMeaning: 'used',
      resetLabel: '10-25 1:00 PM',
      resetAt: null,
    },
  ],
};

const usage: ProviderUsageRead = {
  state: 'ready',
  providerId: 'openai-codex',
  family: 'openai-codex',
  label: 'Provider account limits',
  observedAt: '2026-10-16T12:00:00.000Z',
  cacheAgeMs: 12_000,
  stale: true,
  account,
};

const unreported: ProviderUsageAccount = {
  ...account,
  limits: [
    {
      label: 'Usage window',
      kind: 'window',
      percentage: null,
      percentageMeaning: 'used',
      resetLabel: null,
      resetAt: null,
    },
  ],
};

// Twelve minutes after the fixture's readings.
const atTwelveMinutes = () => {
  setSystemTime(new Date('2026-10-16T12:12:30.000Z'));
  forgetClocks();
};

afterEach(() => {
  setSystemTime();
  forgetClocks();
});

const renderContent = (value?: ProviderUsageRead) =>
  render(
    <Dialog>
      <AccountLimitsContent usage={value && providerUsageSnapshot(value)} />
    </Dialog>,
  );

const content = (value?: ProviderUsageRead) =>
  renderToStaticMarkup(
    <Dialog>
      <AccountLimitsContent usage={value && providerUsageSnapshot(value)} />
    </Dialog>,
  );

const limits = (value?: ProviderUsageRead) =>
  renderToStaticMarkup(<AccountLimits usage={value && providerUsageSnapshot(value)} />);

it('retains usage meters during background refresh without loading text or a layout change', () => {
  const ready = { ...usage, stale: false, account: { ...account, stale: false } };

  const refreshing: ProviderUsageRead = {
    ...ready,
    state: 'loading',
    stale: true,
    account: { ...account, stale: true },
  };

  expect(limits(refreshing)).toBe(limits(ready));
  expect(content(refreshing)).toBe(content(ready));
  expect(content(refreshing)).not.toContain('Loading usage');
});

it('names the account by its provider alone', () => {
  const codex = renderContent({ ...usage, account: { ...account, credentialSource: 'pi' } });

  expect(codex.getByRole('heading', { name: 'Codex' }).textContent).toBe('Codex');
  codex.unmount();

  const openai = renderContent({ ...usage, providerId: 'openai', family: 'openai' });

  expect(openai.getByRole('heading', { name: 'OpenAI' }).textContent).toBe('OpenAI');
  openai.unmount();

  const fallback = renderContent({ ...usage, providerId: null });

  expect(fallback.getByRole('heading', { name: 'Account limits' }).textContent).toBe(
    'Account limits',
  );
});

it('renders compact summary fallbacks for missing, unreported and loading usage', () => {
  for (const [value, label] of [
    [undefined, 'n/a'],
    [{ ...usage, account: unreported }, 'Limits'],
    [{ ...usage, state: 'loading', account: null }, '…'],
  ] as const) {
    const html = limits(value);

    expect(html).toContain(`class="limits-summary-compact" aria-hidden="true">${label}</span>`);
  }
});

it('shows window meters, readable resets and one line saying how old stale limits are', () => {
  atTwelveMinutes();

  const html = content({
    ...usage,
    account: { ...account, limits: [...account.limits, ...unreported.limits] },
  });

  expect(limitsLabel(usage)).toBe('Limits · stale');

  for (const text of [
    'aria-valuetext="0% used"',
    'aria-valuetext="42.5% used"',
    'width:42.5%',
    'Not reported',
    '↻ Oct 24, 9:47 AM',
    '↻ Oct 25, 1:00 PM',
    'Reset time unavailable',
  ]) {
    expect(html).toContain(text);
  }

  expect(html.match(/role="meter"/g)).toHaveLength(2);
  expect(html.match(/Couldn’t refresh, showing limits from 12 min ago\./g)).toHaveLength(1);
});

it('shows no time while the readings are fresh, however long ago they were first read', () => {
  setSystemTime(new Date('2026-10-17T12:00:00.000Z'));
  forgetClocks();

  const html = content({ ...usage, stale: false, account: { ...account, stale: false } });

  expect(html).toContain('42.5% used');
  expect(html).not.toContain('ago');
  expect(html).not.toContain('Updated');
  expect(html).not.toContain('Couldn’t refresh');
});

it('says when usage is unavailable for the account', () => {
  const html = content({
    ...usage,
    state: 'error',
    account: { ...account, status: 'error', errorCode: 'USAGE_UNAVAILABLE', limits: [] },
  });

  expect(html).toContain('Usage unavailable for this account');
});

it('asks for a sign-in rather than calling a signed-out account unavailable', () => {
  const html = content({ ...usage, account: { ...account, errorCode: 'SIGN_IN_REQUIRED' } });

  expect(html.match(/Sign in again to read this account’s usage/g)).toHaveLength(1);
  expect(html).not.toContain('Usage unavailable for this account');
});

const singleWeekly = (): ProviderUsageRead => ({
  ...usage,
  stale: false,
  account: {
    ...account,
    stale: false,
    limits: [
      {
        label: 'Weekly',
        kind: 'window',
        percentage: 25,
        percentageMeaning: 'used',
        resetLabel: '10-24 9:47 AM',
        resetAt: null,
      },
    ],
  },
});

it('shows each window as a rounded percentage, without combining them or inventing unknown ones', () => {
  const single = singleWeekly();

  const trigger = limits(single);

  expect(trigger).toContain(
    '<span class="sr-only">Provider account limits: Weekly: 25% used</span>',
  );
  expect(trigger).toContain('>25%</span>');
  expect(trigger).not.toContain('1 account');
  expect(trigger).not.toContain('↻ Oct');
  expect(content(single)).toContain('↻ Oct 24, 9:47 AM');
});

it('shows no percentage for windows without a reported one', () => {
  const unknown = limits({
    ...singleWeekly(),
    account: {
      ...account,
      limits: account.limits.map((limit) => ({ ...limit, percentage: null })),
    },
  });

  expect(unknown).not.toContain('class="limits-meter-item"');
  expect(unknown).not.toContain('>0%</span>');
});

it('marks stale meters', () => {
  const stale = limits({ ...singleWeekly(), stale: true });

  expect(stale).toContain('Weekly: 25% used · stale');
  expect(stale).toContain('class="limits-meter-item" data-peak="true" style="color:var(--muted)"');
});

it('keeps account stale warnings and actual over-limit percentages visible', () => {
  const html = content({
    ...usage,
    stale: false,
    account: {
      ...account,
      limits: account.limits.map((limit) => ({ ...limit, percentage: 125 })),
    },
  });

  expect(html).toContain(`class="limits-stale">Couldn’t refresh, showing limits from`);
  expect(html).toContain('125% used');
  expect(html).toContain('width:100%');
  expect(html).not.toContain('width:125%');
});

it.each([
  [25, 'var(--teal)', ''],
  [60, 'var(--yellow)', ''],
  [90, 'var(--red)', ' data-warning="true"'],
] as const)(
  'matches the provider icon and chevron to the usage at %s percent',
  (percent, color, warning) => {
    const [first] = account.limits;

    if (!first) throw new Error('Missing fixture limit.');

    const html = limits({
      ...usage,
      stale: false,
      account: { ...account, stale: false, limits: [{ ...first, percentage: percent }] },
    });

    expect(html).toContain(
      `class="runtime-segment runtime-select runtime-quota"${warning} style="color:${color}"`,
    );
    expect(html).toContain('class="lucide lucide-clock"');
    expect(html).toContain('class="lucide lucide-chevron-down"');
    expect(html).toMatch(
      new RegExp(
        `class="limits-meter-item"[^>]*style="color:${color.replaceAll(/[()]/g, String.raw`\$&`)}"`,
      ),
    );
    expect(html).toContain(`<span>${percent}%</span>`);
  },
);

it('explains unavailable providers and missing account sources without calling usage disabled', () => {
  for (const [reason, message] of [
    ['provider-not-selected', 'No provider selected'],
    ['unsupported-provider', 'Account limits are unavailable'],
    ['adapter-not-configured', 'This build of Visor reads no account usage'],
    ['account-not-configured', 'No account configured'],
    ['no-limits-reported', 'No usage percentages reported'],
  ] as const) {
    const html = content({ ...usage, state: 'unavailable', reason, account: null, stale: false });

    expect(html).toContain(message);
    expect(html).not.toContain('0%');
  }
});

it('shows unavailable, loading and failed states without implying zero quota', () => {
  expect(content()).toContain('Account usage is unavailable');
  expect(content()).not.toContain('help-tip-trigger');

  for (const state of ['unavailable', 'loading', 'error'] as const) {
    const value = {
      ...usage,
      state,
      account: null,
      observedAt: null,
      cacheAgeMs: null,
      stale: false,
    };

    const html = content(value);

    expect(html).not.toContain('0%');
    expect(html).not.toContain('0 tokens');
    expect(html).not.toContain('ago');
    expect(limitsLabel(value)).not.toContain('%');
  }

  expect(content({ ...usage, state: 'unavailable', account: null })).toContain(
    'Account usage is unavailable for this provider',
  );
  expect(content({ ...usage, state: 'loading', account: null })).toContain('Loading usage');
  expect(content({ ...usage, state: 'error', account: null })).toContain(
    'Visor tries again in a few minutes',
  );
  expect(
    content({
      ...usage,
      state: 'unavailable',
      reason: 'cli-outdated',
      cliPath: '/opt/old/visor',
      account: null,
    }),
  ).toContain('The visor at /opt/old/visor is older than this Visor. Rebuild it.');

  const trigger = limits({ ...usage, account: unreported });

  expect(trigger).toContain('<span class="sr-only">Provider account limits: Limits · stale</span>');
});

it('shows the 5-hour and weekly windows with extra usage in the status line', () => {
  const html = limits({
    ...usage,
    stale: false,
    account: {
      ...account,
      stale: false,
      limits: [
        ...account.limits.slice(0, 2),
        {
          label: 'Extra usage',
          kind: 'extra',
          percentage: 49.4,
          percentageMeaning: 'used',
          resetLabel: null,
          resetAt: null,
        },
      ],
    },
  });

  expect(html.match(/limits-meter-item/g)).toHaveLength(3);
  expect(html).toContain('<span>43%</span>');
  expect(html).toContain('<span>49%</span>');
  expect(html).toContain('Extra usage: 49.4% used');
});

const claudeCode = (limits: ProviderUsageAccount['limits']): ProviderUsageRead => ({
  ...usage,
  providerId: 'claude-code',
  family: 'claude-code',
  stale: false,
  account: { ...account, label: 'Claude Code', stale: false, limits },
});

const usageWindow = (
  label: string,
  percentage: number,
  resetLabel: string,
  kind: 'window' | 'model' = 'window',
) => ({
  label,
  kind,
  percentage,
  percentageMeaning: 'used' as const,
  resetLabel,
  resetAt: null,
});

it("shows a Claude Code account's Fable window beside its weekly one, and no resets it lacks", () => {
  const weekly = usageWindow('Weekly limit', 40, '10-27 12:00 AM');

  const html = content(
    claudeCode([weekly, usageWindow('Fable Weekly limit', 63, '10-28 9:00 AM', 'model')]),
  );

  for (const text of ['Fable Weekly', 'aria-valuetext="63% used"', '↻ Oct 28, 9:00 AM']) {
    expect(html).toContain(text);
  }

  expect(html.match(/role="meter"/g)).toHaveLength(2);
  expect(html).not.toMatch(/banked|0 resets/i);

  const without = content(claudeCode([weekly]));

  expect(without).not.toContain('Fable');
  expect(without).not.toContain('limits-banked');
});

const work: ProviderUsageRead = {
  ...usage,
  providerId: 'anthropic',
  family: 'anthropic',
  stale: false,
  account: {
    ...account,
    label: 'Anthropic',
    stale: false,
    limits: [
      { ...account.limits[1], label: 'Weekly limit', percentage: 70 },
      {
        label: 'Extra usage',
        kind: 'extra',
        percentage: 24,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
        amount: { used: 120, remaining: 380, limit: 500, unit: 'currency', currency: 'USD' },
      },
    ],
  },
};

it("leads a work Anthropic account's ring with its extra usage spend, and shows the amounts", () => {
  expect(providerUsageSnapshot(work).primary).toEqual({
    label: 'Extra usage',
    kind: 'extra',
    percentage: 24,
  });
  expect(providerUsageSnapshot(usage).primary).toEqual({
    label: 'Weekly window',
    kind: 'window',
    windowMinutes: 10_080,
    percentage: 42.5,
  });

  const view = renderContent(work);

  expect(view.getByRole('heading', { name: 'Anthropic' }).textContent).toBe('Anthropic');
  expect(view.getByText('120 USD of 500 USD used')).toBeTruthy();
});

it('warns about the limit its ring shows, so a fuller plan window on a billed account stays quiet', () => {
  const [weekly, extra] = work.account?.limits ?? [];

  if (!weekly || !extra) throw new Error('Missing fixture limits.');

  const quiet = limits({
    ...work,
    account: { ...work.account!, limits: [{ ...weekly, percentage: 90 }, extra] },
  });

  const near = limits({
    ...work,
    account: { ...work.account!, limits: [weekly, { ...extra, percentage: 90 }] },
  });

  expect(quiet).not.toContain('data-warning');
  expect(near).toContain('data-warning="true"');
});

it('lists balances and spend apart from the limits, and says plainly when to sign in again', () => {
  const html = content({
    ...usage,
    providerId: 'vercel-ai-gateway',
    family: 'vercel-ai-gateway',
    stale: false,
    account: {
      ...account,
      label: 'Vercel AI Gateway',
      stale: false,
      limits: [],
      readings: [{ label: 'Balance', value: 12.5, unit: 'currency', currency: 'EUR' }],
    },
  });

  expect(html).toContain('<dt>Balance</dt><dd>12.5 EUR</dd>');
  expect(html).not.toContain('No limits reported');

  const expired = content({
    ...usage,
    state: 'error',
    stale: false,
    account: {
      ...account,
      status: 'error',
      errorCode: 'SIGN_IN_REQUIRED',
      limits: [],
      stale: false,
    },
  });

  expect(expired).toContain('Sign in again');
  expect(expired).not.toContain('Couldn’t refresh');
});

it("says why a reading is old, and names the account it's for", () => {
  atTwelveMinutes();

  const html = content({
    ...usage,
    stale: false,
    account: { ...account, stale: true, errorReason: 'network', accountName: 'work@example.com' },
  });

  expect(html).toContain(
    'Couldn’t refresh, showing limits from 12 min ago: the provider couldn’t be reached.',
  );
  expect(html).toContain('<span class="limits-account-name">work@example.com</span>');
});

it('shows an organization’s Copilot pool as credits used of its limit, with the spend beyond it apart', () => {
  const copilot: ProviderUsageRead = {
    ...usage,
    providerId: 'github-copilot',
    family: 'github-copilot',
    stale: false,
    account: {
      ...account,
      label: 'GitHub Copilot',
      credentialSource: 'github-cli',
      stale: false,
      accountName: 'acme',
      limits: [
        {
          label: 'Included credits',
          kind: 'credits',
          percentage: 86,
          percentageMeaning: 'used',
          resetLabel: '11-30 6:00 PM',
          resetAt: '2026-12-01T00:00:00.000Z',
          amount: { used: 6533, limit: 7600, unit: 'count' },
        },
      ],
      readings: [{ label: 'Additional usage', value: 0, unit: 'usd' }],
    },
  };

  const html = content(copilot);

  expect(providerUsageSnapshot(copilot).primary).toEqual({
    label: 'Included credits',
    kind: 'credits',
    percentage: 86,
  });
  expect(html).toContain('acme');
  expect(html).toContain('Included credits');
  expect(html).toContain('6,533 of 7,600 used');
  expect(html).toContain('Nov 30');
  expect(html).toContain('Additional usage');
  expect(html).toContain('$0.00');
});
