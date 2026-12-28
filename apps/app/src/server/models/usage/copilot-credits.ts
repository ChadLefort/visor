import { getLogger } from '@logtape/logtape';
import {
  copilotCreditsPath,
  parseCopilotCredits,
  parseGithubLogin,
} from '@visor/shared/models/copilot-credits';
import type { CopilotCredits, CopilotCreditUse } from '@visor/shared/models/copilot-credits';
import { formatUsageAmount } from '@visor/shared/models/provider-usage';
import { costLabel } from '@visor/shared/models/session-usage';
import { USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { UsageRange } from '@visor/shared/models/usage-history';
import { localTimeZone } from '@visor/shared/time/time-zone';

import { createPromiseCache } from '~/server/cache/promises';
import { fetchFailure, GithubFailure, httpFailure } from '~/server/github/failures';
import type { GithubFetch } from '~/server/github/rest';
import { localDay } from '~/server/time/local-day';

import { readCopilotOrganization } from './copilot-source';

const logger = getLogger(['visor', 'usage']);

const DAY_MS = 86_400_000;

// oxlint-disable-next-line visor/comments -- GitHub's billing lags
// GitHub can still add to a day's bill after it ends.
const OPEN_DAYS = 3;

const MAX_KEPT_DAYS = 2 * Math.max(...Object.values(USAGE_RANGE_DAYS));

// oxlint-disable-next-line visor/comments -- GitHub's billing calendar
// GitHub's billing days are UTC's, so its day can start while it's still yesterday here.
const billingDays = (range: UsageRange, now: number, timeZone: string) => {
  const today = Math.min(Date.parse(localDay(now, 'UTC')), Date.parse(localDay(now, timeZone)));
  const count = USAGE_RANGE_DAYS[range];

  return Array.from({ length: count }, (_, index) =>
    localDay(today - (count - 1 - index) * DAY_MS, 'UTC'),
  );
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

const totalOf = (uses: readonly CopilotCreditUse[], amount: 'credits' | 'worth' | 'billed') =>
  sum(uses.map((use) => use[amount]));

const noteOf = (organization: string, uses: readonly CopilotCreditUse[], days: number) => {
  if (!uses.length) {
    return `You used no Copilot credits through ${organization} in these ${days} days.`;
  }

  const billed = totalOf(uses, 'billed');
  const plan = `${organization}'s plan`;

  const paid =
    billed > 0 ? `${costLabel(billed)} of it billed beyond ${plan}` : `covered by ${plan}`;

  return `${formatUsageAmount(totalOf(uses, 'credits'))} credits, worth ${costLabel(totalOf(uses, 'worth'))}, ${paid}. GitHub counts your Copilot use everywhere, Visor and Pi included, so this isn't added to your spend.`;
};

const creditsOf = (organization: string, days: string[], used: CopilotCreditUse[][]) => {
  const uses = used.flat();

  const models = [...new Set(uses.map((use) => use.model))]
    .map((name) => ({
      name,
      daily: used.map((day) =>
        totalOf(
          day.filter((use) => use.model === name),
          'credits',
        ),
      ),
    }))
    .toSorted((a, b) => sum(b.daily) - sum(a.daily));

  return { days, models, note: noteOf(organization, uses, days.length) };
};

type Clock = { now?: () => number; timeZone?: () => string };

export const createCopilotCredits = (
  accounts: string,
  github: GithubFetch,
  { now = Date.now, timeZone = localTimeZone }: Clock = {},
) => {
  const kept = createPromiseCache<string, CopilotCreditUse[]>({ maxEntries: MAX_KEPT_DAYS });

  const read = async (path: string): Promise<unknown> => {
    const response = await github(path);

    if (!response.ok) throw await httpFailure(response);

    return response.json();
  };

  const readDay = async (organization: string, login: string, day: string) => {
    const uses = parseCopilotCredits(
      await read(copilotCreditsPath(organization, login, day)),
      login,
    );

    if (!uses) throw new GithubFailure('other');

    return uses;
  };

  const readDays = async (organization: string, days: string[]) => {
    const login = parseGithubLogin(await read('user'));

    if (!login) throw new GithubFailure('other');

    return Promise.all(
      days.map((day, index) => {
        const load = () => readDay(organization, login, day);

        return index >= days.length - OPEN_DAYS
          ? load()
          : kept.read(`${organization}/${login}/${day}`, load);
      }),
    );
  };

  return async (range: UsageRange): Promise<CopilotCredits> => {
    const organization = await readCopilotOrganization(accounts);

    if (!organization) return { days: [], models: [] };

    const days = billingDays(range, now(), timeZone());

    try {
      return creditsOf(organization, days, await readDays(organization, days));
    } catch (error) {
      logger.info("The owner's Copilot credits couldn't be read: {kind}", {
        kind: fetchFailure(error).kind,
      });

      return {
        days: [],
        models: [],
        note: `Your Copilot credits through ${organization} couldn't be read from GitHub.`,
      };
    }
  };
};
