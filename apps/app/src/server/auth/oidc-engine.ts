import { AsyncLocalStorage } from 'node:async_hooks';

import { oidcDiscoveryUrl, oidcPreset } from '@visor/shared/oidc';
import { APIError } from 'better-auth/api';
import { betterAuth, type BetterAuthOptions } from 'better-auth/minimal';
import { and, eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import {
  account as accountTable,
  session as sessionTable,
  sessionContext,
  verification,
} from '@/server/database/schema';

import { shortenSessionResponse } from './cookie-utils';
import { baseAuthOptions } from './engine-options';
import { OIDC_PROVIDER_ID, type OidcStore, type StoredOidcConfig } from './oidc-store';

const MOBILE_CALLBACK_SCHEME = 'visor://auth';

type OidcCallbackContext = {
  isLink: boolean;
  rememberMe: boolean;
  mobile: boolean;
  capturedEmail?: string | null;
  createdSessionId?: string;
};

type OidcEngineInput = {
  store: OwnedStore;
  origin: string;
  secret: string;
  ownerId: string;
  oidcStore: OidcStore;
  issueMobileClaim: () => string;
};

const SYNTHETIC_EMAIL_SUFFIX = '@oidc.visor.invalid';

const fetchGithubProfile = async (accessToken: string) => {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Visor',
  };

  const userResponse = await fetch('https://api.github.com/user', { headers });

  if (!userResponse.ok) return null;

  const profile = (await userResponse.json()) as {
    id?: number | string;
    login?: string;
    name?: string | null;
    email?: string | null;
    avatar_url?: string | null;
  };

  if (profile.id === undefined || profile.id === null) return null;

  let email = profile.email ?? null;

  if (!email) {
    const emailResponse = await fetch('https://api.github.com/user/emails', { headers }).catch(
      () => null,
    );

    if (emailResponse?.ok) {
      const emails = (await emailResponse.json()) as {
        email: string;
        primary?: boolean;
        verified?: boolean;
      }[];

      const primary =
        emails.find((entry) => entry.primary && entry.verified) ??
        emails.find((entry) => entry.verified) ??
        emails[0];

      email = primary?.email ?? null;
    }
  }

  return {
    id: String(profile.id),
    email: email ?? `${profile.id}+${profile.login ?? 'owner'}@users.noreply.github.com`,
    emailVerified: Boolean(email),
    name: profile.name || profile.login || 'Owner',
    image: profile.avatar_url ?? undefined,
    realEmail: email,
  };
};

const providerConfig = (
  config: StoredOidcConfig,
  origin: string,
  context: AsyncLocalStorage<OidcCallbackContext>,
) => {
  const preset = oidcPreset(config.preset);

  const common = {
    providerId: OIDC_PROVIDER_ID,
    name: config.displayName,
    clientId: config.clientId,
    ...(config.clientSecret ? { clientSecret: config.clientSecret } : {}),
    scopes: config.scopes,
    redirectURI: `${origin}/api/auth/oidc/callback`,
    pkce: true,
    disableSignUp: true,
    disableImplicitSignUp: true,
    overrideUserInfo: false,
  };

  if (preset.protocol === 'oauth2-github') {
    return {
      ...common,
      authorizationUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      authorizationHeaders: { Accept: 'application/json' },
      getUserInfo: async (tokens: { accessToken?: string }) => {
        if (!tokens.accessToken) return null;

        const profile = await fetchGithubProfile(tokens.accessToken);

        if (!profile) return null;

        const state = context.getStore();

        if (state && profile.realEmail) state.capturedEmail = profile.realEmail;

        return {
          id: profile.id,
          email: profile.email,
          emailVerified: profile.emailVerified,
          name: profile.name,
          image: profile.image,
        };
      },
    };
  }

  return {
    ...common,
    discoveryUrl: oidcDiscoveryUrl(config.issuerUrl),
    requireIdTokenVerification: true,
    mapProfileToUser: (profile: Record<string, unknown>) => {
      const email =
        typeof profile.email === 'string' && profile.email.trim() ? profile.email : null;

      const state = context.getStore();

      if (state && email && !email.endsWith(SYNTHETIC_EMAIL_SUFFIX)) state.capturedEmail = email;

      if (email) return {};

      const subject = String(profile.sub ?? profile.id ?? 'owner');

      return {
        email: `${subject}${SYNTHETIC_EMAIL_SUFFIX}`,
        name: typeof profile.name === 'string' && profile.name.trim() ? profile.name : 'Owner',
      };
    },
  };
};

const oidcDatabaseHooks = (
  input: OidcEngineInput,
  context: AsyncLocalStorage<OidcCallbackContext>,
): BetterAuthOptions['databaseHooks'] => ({
  user: {
    create: {
      before: async () => {
        throw new APIError('FORBIDDEN');
      },
    },
  },
  account: {
    create: {
      before: async (account) => {
        if (
          !context.getStore()?.isLink ||
          account.userId !== input.ownerId ||
          account.providerId !== OIDC_PROVIDER_ID
        )
          throw new APIError('FORBIDDEN');

        // Single-owner invariant: replace any previous OIDC binding when re-linking.
        input.store.db
          .delete(accountTable)
          .where(
            and(
              eq(accountTable.userId, input.ownerId),
              eq(accountTable.providerId, OIDC_PROVIDER_ID),
            ),
          )
          .run();
      },
    },
  },
  session: {
    create: {
      before: async (session) => {
        const state = context.getStore();
        const current = input.oidcStore.status();

        if (
          !state ||
          state.isLink ||
          session.userId !== input.ownerId ||
          !current.enabled ||
          !current.linked
        )
          throw new APIError('UNAUTHORIZED');
      },
      after: async (session) => {
        const state = context.getStore();

        if (!state) throw new APIError('UNAUTHORIZED');

        state.createdSessionId = session.id;
        input.store.db
          .insert(sessionContext)
          .values({ sessionId: session.id, source: 'oidc', deviceId: null })
          .run();
      },
    },
  },
});

const buildOidcAuth = async (
  input: OidcEngineInput,
  config: StoredOidcConfig,
  context: AsyncLocalStorage<OidcCallbackContext>,
) => {
  // Dynamically loaded only when OIDC is configured and an /api/auth/oidc/* request arrives.
  const { genericOAuth } = await import('better-auth/plugins/generic-oauth');

  return betterAuth({
    ...baseAuthOptions(input, {
      cookies: {
        state: { attributes: { sameSite: 'lax' } },
        oauth_state: { attributes: { sameSite: 'lax' } },
      },
    }),
    account: {
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        trustedProviders: [OIDC_PROVIDER_ID],
      },
    },
    plugins: [genericOAuth({ config: [providerConfig(config, input.origin, context)] })],
    databaseHooks: oidcDatabaseHooks(input, context),
  });
};

const peekStateMetadata = (store: OwnedStore, stateParam: string | null) => {
  if (!stateParam) return { isLink: false, rememberMe: true, mobile: false };

  const row = store.db
    .select({ value: verification.value })
    .from(verification)
    .where(eq(verification.identifier, `auth-state:${stateParam}`))
    .get();

  if (!row) return { isLink: false, rememberMe: true, mobile: false };

  try {
    const parsed = JSON.parse(row.value) as {
      link?: unknown;
      rememberMe?: unknown;
      mobile?: unknown;
    };

    return {
      isLink: Boolean(parsed.link),
      rememberMe: parsed.rememberMe !== false,
      mobile: Boolean(parsed.mobile),
    };
  } catch {
    return { isLink: false, rememberMe: true, mobile: false };
  }
};

const mobileRedirect = (query: string) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: `${MOBILE_CALLBACK_SCHEME}?${query}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });

const finalizeMobileCallback = (
  input: OidcEngineInput,
  state: OidcCallbackContext,
  response: Response,
) => {
  if (state.createdSessionId) {
    // Discard the browser session created during callback; the phone mints its own via /mobile/redeem.
    input.store.db.delete(sessionTable).where(eq(sessionTable.id, state.createdSessionId)).run();

    return mobileRedirect(`claim=${encodeURIComponent(input.issueMobileClaim())}`);
  }

  const location = response.headers.get('location') ?? '';

  const error =
    location && URL.canParse(location) ? new URL(location).searchParams.get('error') : null;

  return mobileRedirect(`error=${encodeURIComponent(error || 'unauthorized')}`);
};

const finalizeCallbackResponse = (
  input: OidcEngineInput,
  state: OidcCallbackContext,
  response: Response,
) => {
  if (state.isLink) {
    const location = response.headers.get('location') ?? '';

    if (
      response.status >= 300 &&
      response.status < 400 &&
      location.includes('oidc=linked') &&
      input.oidcStore.isLinked()
    )
      input.oidcStore.recordLinked(state.capturedEmail ?? null);

    return response;
  }

  if (state.mobile) return finalizeMobileCallback(input, state, response);

  if (state.rememberMe || !state.createdSessionId) return response;

  return shortenSessionResponse(input.store, state.createdSessionId, response);
};

export const createOidcEngine = (input: OidcEngineInput) => {
  const context = new AsyncLocalStorage<OidcCallbackContext>();
  let cached: { revision: number; engine: ReturnType<typeof buildOidcAuth> } | undefined;

  const getEngine = async () => {
    const config = input.oidcStore.read();

    if (!config) return null;

    const revision = input.oidcStore.revision();

    if (!cached || cached.revision !== revision)
      cached = { revision, engine: buildOidcAuth(input, config, context) };

    return cached.engine;
  };

  return {
    startLink: async (headers: Headers) => {
      const engine = await getEngine();

      return engine
        ? engine.api.linkSocialAccount({
            headers,
            body: {
              provider: OIDC_PROVIDER_ID,
              callbackURL: `${input.origin}/settings/account?oidc=linked`,
              errorCallbackURL: `${input.origin}/settings/account?oidc=error`,
              disableRedirect: true,
            },
            asResponse: true,
          })
        : null;
    },
    startSignIn: async (
      headers: Headers,
      options: {
        callbackURL: string;
        errorCallbackURL: string;
        rememberMe: boolean;
        mobile?: boolean;
      },
    ) => {
      const engine = await getEngine();

      return engine
        ? engine.api.signInSocial({
            headers,
            body: {
              provider: OIDC_PROVIDER_ID,
              callbackURL: options.callbackURL,
              errorCallbackURL: options.errorCallbackURL,
              disableRedirect: true,
              additionalData: {
                rememberMe: options.rememberMe,
                ...(options.mobile ? { mobile: true } : {}),
              },
            },
            asResponse: true,
          })
        : null;
    },
    handleCallback: async (request: Request) => {
      const engine = await getEngine();

      if (!engine) return null;

      const url = new URL(request.url);

      const state: OidcCallbackContext = peekStateMetadata(
        input.store,
        url.searchParams.get('state'),
      );

      // Route Better Auth's internal /api/auth/callback/oidc handler under Visor's callback path.
      const internalUrl = new URL(
        `/api/auth/callback/${OIDC_PROVIDER_ID}${url.search}`,
        input.origin,
      );

      const rewritten = new Request(internalUrl.toString(), {
        method: request.method,
        headers: request.headers,
        signal: request.signal,
      });

      const response = await context.run(state, () => engine.handler(rewritten));

      return finalizeCallbackResponse(input, state, response);
    },
  };
};

export type OidcEngine = ReturnType<typeof createOidcEngine>;
