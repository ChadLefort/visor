import { JiraLoginUpdateSchema, jiraSiteOf, keepsJiraToken } from '@visor/shared/jira/jira-login';
import type { JiraLoginUpdate, JiraSavedLogin } from '@visor/shared/jira/jira-login';
import { parseRequest, RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { SecretRow } from '~/server/database/secret-rows';

import type { CliLogin } from './cli-login';
import { createJiraRest, JiraRefusal } from './panel';
import type { JiraLogin, JiraRest } from './panel';

const StoredLoginSchema = z.object({ url: z.string(), email: z.string(), token: z.string() });

export const parseJiraLoginUpdate = (input: unknown) =>
  parseRequest(
    JiraLoginUpdateSchema,
    input,
    'Give the https address of your Jira, the email you sign in with and an API token.',
  );

const LastLoginSchema = z.object({ url: z.string(), email: z.optional(z.string()) });

const MyselfSchema = z.object({ accountId: z.string() });

const hostOf = (url: string) => new URL(url).host;

const requireAccepted = async (rest: JiraRest, login: JiraLogin) => {
  try {
    MyselfSchema.parse(await rest.request('/myself'));
  } catch (error) {
    throw new RequestError(
      'invalid-request',
      error instanceof JiraRefusal
        ? `${hostOf(login.url)} didn’t accept that email and API token.`
        : `No Jira answered at ${hostOf(login.url)}. Check the address and your connection.`,
      { cause: error },
    );
  }
};

type Changed = { account: boolean; site: boolean };

type Leave = (changed: Changed) => Promise<void>;

type JiraLoginsOptions = {
  row: SecretRow;
  connect?: (login: JiraLogin) => JiraRest;
  cliLogin: () => Promise<CliLogin | undefined>;
};

export const openJiraLogins = async ({
  row,
  connect = (login) => createJiraRest({ login }),
  cliLogin,
}: JiraLoginsOptions) => {
  const connected = (login: JiraLogin) => ({ login, rest: connect(login) });
  const kept = await row.read();
  const stored = StoredLoginSchema.safeParse(kept).data;
  let current = stored && connected(stored);
  let last = LastLoginSchema.safeParse(kept).data;
  let saving = Promise.resolve();

  const view = async (): Promise<JiraSavedLogin | undefined> => {
    if (current) {
      const { url, email } = current.login;

      return { url, email, tokenSet: true };
    }

    const found = last ? undefined : await cliLogin();

    return found && { ...found, tokenSet: false };
  };

  const loginFrom = (input: Exclude<JiraLoginUpdate, { remove: true }>): JiraLogin => {
    const url = jiraSiteOf(input.url) ?? '';
    const { email } = input;
    const kept = current?.login;
    const keeps = keepsJiraToken(kept && { ...kept, tokenSet: true }, { url, email });
    const token = input.token ?? (keeps ? kept?.token : undefined);

    if (!token) throw new RequestError('invalid-request', 'Paste an API token for that account.');

    return { url, email, token };
  };

  // oxlint-disable-next-line visor/comments -- a poll of Jira may be under way, and its answer is dropped once the login it asked with is gone
  /** Clears what the old login left behind while no login is in place, so a failure leaves the old one to try again from. */
  const replace = async (
    next: typeof current,
    kept: typeof last | JiraLogin,
    leave: () => Promise<void>,
  ) => {
    const before = current;

    current = undefined;

    try {
      await leave();
      await row.write(kept);
    } catch (error) {
      current = before;

      throw error;
    }

    current = next;
  };

  const change = async (input: JiraLoginUpdate, leave: Leave) => {
    if ('remove' in input) {
      const kept = last && { url: last.url };

      await replace(undefined, kept, () => leave({ account: true, site: false }));
      last = kept;

      return;
    }

    const next = connected(loginFrom(input));
    const { url, email } = next.login;

    await requireAccepted(next.rest, next.login);

    const before = last ?? (await cliLogin());

    const site = before !== undefined && before.url !== url;
    const changed = { account: site || before?.email !== email, site };

    await replace(next, next.login, () => leave(changed));
    last = { url, email };
  };

  const save = (input: JiraLoginUpdate, leave: Leave) => {
    const saved = saving.then(() => change(input, leave));

    saving = saved.catch(() => {});

    return saved;
  };

  return { rest: () => current?.rest, site: () => current?.login.url, view, save };
};

export type JiraLogins = Awaited<ReturnType<typeof openJiraLogins>>;
