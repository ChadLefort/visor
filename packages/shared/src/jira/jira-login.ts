import * as z from 'zod/mini';

const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

export const jiraSiteOf = (value: string) => {
  const text = value.trim();
  const address = SCHEME.test(text) ? text : `https://${text}`;
  const url = URL.canParse(address) ? new URL(address) : undefined;

  return url?.protocol === 'https:' &&
    url.hostname.includes('.') &&
    !url.username &&
    !url.password &&
    !url.port
    ? url.origin
    : undefined;
};

export const JiraLoginUpdateSchema = z.union([
  z.strictObject({ remove: z.literal(true) }),
  z.strictObject({
    url: z.string().check(
      z.maxLength(2048),
      z.refine((value) => jiraSiteOf(value) !== undefined),
    ),
    email: z.string().check(z.trim(), z.maxLength(320), z.regex(/^[^\s@:]+@[^\s@:]+$/)),
    token: z.optional(
      z.string().check(z.trim(), z.minLength(1), z.maxLength(4096), z.regex(/^\S+$/)),
    ),
  }),
]);

export type JiraLoginUpdate = z.infer<typeof JiraLoginUpdateSchema>;

export const JiraSavedLoginSchema = z.object({
  url: z.string(),
  email: z.string(),
  tokenSet: z.boolean(),
});

export type JiraSavedLogin = z.infer<typeof JiraSavedLoginSchema>;

export const keepsJiraToken = (
  login: JiraSavedLogin | undefined,
  { url, email }: { url: string; email: string },
) => login?.tokenSet === true && login.url === jiraSiteOf(url) && login.email === email.trim();

export const JIRA_LOGIN_COPY = {
  address: 'Jira address',
  addressExample: 'your-team.atlassian.net',
  email: 'Email',
  emailExample: 'you@example.com',
  token: 'API token',
  tokenSaved: 'Saved. Paste a new one to replace it.',
  tokenAbout: 'Visor keeps it on the computer it runs on and sends it only to your Jira.',
  tokenLink: 'Create a token',
  tokenUrl: 'https://id.atlassian.com/manage-profile/security/api-tokens',
  connect: 'Connect',
  save: 'Save',
  checking: 'Checking with Jira...',
  disconnect: 'Disconnect',
  disconnectAsk: 'Disconnect Jira?',
  disconnectAbout:
    'Visor forgets the API token. Your boards, stages and linked projects stay for when you connect again.',
} as const;
