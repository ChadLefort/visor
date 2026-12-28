import * as z from 'zod/mini';

const GithubUserSchema = z.object({ login: z.string().check(z.minLength(1)) });

export const parseGithubLogin = (body: unknown) => GithubUserSchema.safeParse(body).data?.login;

export const copilotCreditsPath = (organization: string, login: string, period: string) => {
  const [year = '', month = '', day] = period.split('-').map((part) => String(Number(part)));
  const query = new URLSearchParams({ user: login, year, month, ...(day ? { day } : {}) });

  return `organizations/${encodeURIComponent(organization)}/settings/billing/ai_credit/usage?${query}`;
};

const CopilotBillingSchema = z.object({
  user: z.string(),
  usageItems: z.array(
    z.object({
      model: z.string(),
      grossQuantity: z.number(),
      grossAmount: z.number(),
      netAmount: z.number(),
    }),
  ),
});

export type CopilotCreditUse = { model: string; credits: number; worth: number; billed: number };

// oxlint-disable-next-line visor/comments -- GitHub's billing API
// Without a login to filter by, GitHub answers for the whole organization, and names no user.
export const parseCopilotCredits = (body: unknown, login: string): CopilotCreditUse[] | null => {
  const { data } = CopilotBillingSchema.safeParse(body);

  if (data?.user.toLowerCase() !== login.toLowerCase()) return null;

  return data.usageItems.map((item) => ({
    model: item.model,
    credits: item.grossQuantity,
    worth: item.grossAmount,
    billed: item.netAmount,
  }));
};

export type CopilotCredits = {
  days: string[];
  models: { name: string; daily: number[] }[];
  note?: string;
};
