import { AsyncLocalStorage } from 'node:async_hooks';

import { getLogger } from '@logtape/logtape';
import {
  MOBILE_SIGN_IN_ERROR_CODES,
  OIDC_CALLBACK_PATH,
  OIDC_RETURN_PARAM,
  oidcReturnUrl,
  PkceCodeChallengeSchema,
} from '@visor/shared/auth/auth';
import { MobileLoopbackCallbackSchema } from '@visor/shared/auth/mobile-callback';
import {
  isIssuerUrlAllowed,
  oidcDiscoveryUrl,
  oidcIssuerMatches,
  oidcPreset,
} from '@visor/shared/auth/oidc';
import { keepValid, reportOnce } from '@visor/shared/wire';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import {
  addOAuthServerContext,
  APIError,
  createAuthMiddleware,
  getOAuthState,
} from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import type { BetterAuthOptions } from 'better-auth/minimal';
import { eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';
import * as schema from '~/server/database/schema';
import { session as sessionTable, sessionContext } from '~/server/database/schema';

import { applyRememberMeHook } from './cookie-utils';
import { baseAuthOptions } from './engine-options';
import { mobileCallback, redirectResponse } from './mobile-sign-in';
import { OIDC_PROVIDER_ID } from './oidc-store';
import type { OidcStore, StoredOidcConfig } from './oidc-store';
import { SHORT_SESSION_LIFETIME_SECONDS } from './policy';
import { cameOverNetwork } from './request-policy';

const GITHUB_FETCH_TIMEOUT_MS = 10_000;
const SYNTHETIC_EMAIL_SUFFIX = '@oidc.visor.invalid';

type OidcFlow = {
  isLink: boolean;
  rememberMe: boolean;
  mobileCodeChallenge?: string;
  mobileCallback?: string;
};

type OidcStart = Pick<OidcFlow, 'rememberMe' | 'mobileCodeChallenge' | 'mobileCallback'>;

type OidcCallbackContext = {
  start?: OidcStart;
  flow?: OidcFlow;
  capturedEmail?: string | null;
  createdSessionId?: string;
};

type OidcEngineInput = {
  store: OwnedStore;
  origin: string;
  secret: string;
  ownerId: string;
  oidcStore: OidcStore;
  issueMobileClaim: (codeChallenge: string) => string;
};

type RunDb = <T>(work: () => T | Promise<T>) => Promise<T>;

const GithubProfileSchema = z.object({
  id: z.union([z.number(), z.string()]),
  login: z.optional(z.string()),
  name: z.nullish(z.string()),
  email: z.nullish(z.string()),
  avatar_url: z.nullish(z.string()),
});

const GithubEmailSchema = z.object({
  email: z.string(),
  primary: z.optional(z.boolean()),
  verified: z.optional(z.boolean()),
});

const logger = getLogger(['visor', 'auth', 'oidc']);

const reportSkipped = reportOnce();

const githubEmails = (value: unknown) =>
  keepValid(
    z.safeParse(z.array(z.unknown()), value).data ?? [],
    GithubEmailSchema,
    ({ index, problem }) => {
      reportSkipped([index, problem], () => {
        logger.warning('GitHub email {index} was skipped: {problem}', { index, problem });
      });
    },
  );

const fetchGithubProfile = async (accessToken: string) => {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Visor',
  };

  const userResponse = await fetch('https://api.github.com/user', {
    headers,
    signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
  });

  if (!userResponse.ok) return null;

  const parsed = GithubProfileSchema.safeParse(await userResponse.json());

  if (!parsed.success) return null;

  const profile = parsed.data;

  let email = profile.email ?? null;

  if (!email) {
    const emailResponse = await fetch('https://api.github.com/user/emails', {
      headers,
      signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
    }).catch(() => null);

    if (emailResponse?.ok) {
      const emails = githubEmails(await emailResponse.json());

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

const githubUserInfo =
  (context: AsyncLocalStorage<OidcCallbackContext>) => async (tokens: { accessToken?: string }) => {
    if (!tokens.accessToken) return null;

    const state = context.getStore();
    const profile = await fetchGithubProfile(tokens.accessToken);

    if (!profile) return null;

    if (state && profile.realEmail) state.capturedEmail = profile.realEmail;

    return {
      id: profile.id,
      email: profile.email,
      emailVerified: profile.emailVerified,
      name: profile.name,
      image: profile.image,
    };
  };

const mapOidcProfile =
  (context: AsyncLocalStorage<OidcCallbackContext>) => (profile: Record<string, unknown>) => {
    const email = typeof profile.email === 'string' && profile.email.trim() ? profile.email : null;
    const state = context.getStore();

    if (state && email && !email.endsWith(SYNTHETIC_EMAIL_SUFFIX)) state.capturedEmail = email;

    if (email) return {};

    const rawSubject = profile.sub ?? profile.id;

    const subject =
      typeof rawSubject === 'string' || typeof rawSubject === 'number'
        ? String(rawSubject)
        : 'owner';

    return {
      email: `${subject}${SYNTHETIC_EMAIL_SUFFIX}`,
      name: typeof profile.name === 'string' && profile.name.trim() ? profile.name : 'Owner',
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
    redirectURI: `${origin}${OIDC_CALLBACK_PATH}`,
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
      getUserInfo: githubUserInfo(context),
    };
  }

  return {
    ...common,
    discoveryUrl: oidcDiscoveryUrl(config.issuerUrl),
    requireIdTokenVerification: true,
    mapProfileToUser: mapOidcProfile(context),
  };
};

/**
 * Better Auth's Drizzle adapter, with each query admitted through `store.access` so Durable's
 * async transactions never interleave with it. Only the queries hold the lock: the IdP discovery,
 * token and userinfo requests Better Auth makes between them run outside it. Every adapter method
 * is async, so wrapping all of them keeps new adapter methods serialized too.
 */
const serializedDrizzleAdapter = (
  store: OwnedStore,
  runDb: RunDb,
): BetterAuthOptions['database'] => {
  const baseFactory = drizzleAdapter(store.db, { provider: 'sqlite', schema });

  return (options) =>
    new Proxy(baseFactory(options), {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);

        if (typeof value !== 'function') return value;

        return (...args: unknown[]) => runDb((): unknown => Reflect.apply(value, target, args));
      },
    });
};

// Better Auth keeps the state for the request it is handling, so this reads inside its hooks only.
const readFlow = async (): Promise<OidcFlow | undefined> => {
  const state = await getOAuthState();

  if (!state) return undefined;

  const challenge = PkceCodeChallengeSchema.safeParse(state.serverContext?.mobileCodeChallenge);

  const callback = challenge.success
    ? MobileLoopbackCallbackSchema.safeParse(state.serverContext?.mobileCallback)
    : undefined;

  return {
    isLink: Boolean(state.link),
    rememberMe: state.serverContext?.rememberMe !== false,
    ...(challenge.success ? { mobileCodeChallenge: challenge.data } : {}),
    ...(callback?.success ? { mobileCallback: callback.data } : {}),
  };
};

type HookContext = { context: { socialProviders: { id: string; issuer?: string }[] } } | null;

// The discovery document decides which keys sign an ID token, so it has to speak for the issuer
// the owner saved. Better Auth may fetch it again later, so this checks as trust is given.
const assertSavedIssuer = (config: StoredOidcConfig, ctx: HookContext | undefined) => {
  if (oidcPreset(config.preset).protocol !== 'oidc') return;

  const issuer = ctx?.context.socialProviders.find(({ id }) => id === OIDC_PROVIDER_ID)?.issuer;

  if (!issuer || !oidcIssuerMatches(config.issuerUrl, issuer)) throw new APIError('FORBIDDEN');
};

const WITHOUT_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

const beforeOidcAccountCreate =
  (input: OidcEngineInput, config: StoredOidcConfig, runDb: RunDb) =>
  async <T extends { userId: string; providerId: string }>(account: T, ctx?: HookContext) => {
    if (
      !(await readFlow())?.isLink ||
      account.userId !== input.ownerId ||
      account.providerId !== OIDC_PROVIDER_ID
    ) {
      throw new APIError('FORBIDDEN');
    }

    assertSavedIssuer(config, ctx);

    if (await runDb(() => input.oidcStore.isLinked())) throw new APIError('CONFLICT');

    // Visor never calls the provider again after sign-in, so its tokens are not kept.
    return { data: { ...account, ...WITHOUT_TOKENS } };
  };

const beforeOidcSessionCreate =
  (input: OidcEngineInput, config: StoredOidcConfig) =>
  async <T extends { userId: string }>(session: T, ctx?: HookContext) => {
    const flow = await readFlow();

    if (!flow || flow.isLink || session.userId !== input.ownerId) {
      throw new APIError('UNAUTHORIZED');
    }

    assertSavedIssuer(config, ctx);

    if (!flow.rememberMe && !flow.mobileCodeChallenge) {
      return {
        data: {
          ...session,
          expiresAt: new Date(Date.now() + SHORT_SESSION_LIFETIME_SECONDS * 1000),
        },
      };
    }
  };

const oidcDatabaseHooks = (
  input: OidcEngineInput,
  config: StoredOidcConfig,
  context: AsyncLocalStorage<OidcCallbackContext>,
  runDb: RunDb,
): BetterAuthOptions['databaseHooks'] => ({
  user: {
    create: {
      before: async () => {
        throw new APIError('FORBIDDEN');
      },
    },
  },
  account: {
    create: { before: beforeOidcAccountCreate(input, config, runDb) },
    update: {
      before: async (account) => {
        // oxlint-disable-next-line visor/comments
        // Better Auth updates instead of creating when a link flow finds its identity already bound.
        if ((await readFlow())?.isLink) throw new APIError('CONFLICT');

        return { data: { ...account, ...WITHOUT_TOKENS } };
      },
    },
  },
  session: {
    create: {
      before: beforeOidcSessionCreate(input, config),
      after: async (session, ctx) => {
        const state = context.getStore();

        if (!state) throw new APIError('UNAUTHORIZED');

        state.createdSessionId = session.id;
        await runDb(() => {
          input.store.db
            .insert(sessionContext)
            .values({
              sessionId: session.id,
              source: 'oidc',
              deviceId: null,
              loopback: !cameOverNetwork(ctx?.headers ?? new Headers()),
            })
            .run();
        });
      },
    },
  },
});

const buildOidcAuth = async (
  input: OidcEngineInput,
  config: StoredOidcConfig,
  publicOrigin: string,
  context: AsyncLocalStorage<OidcCallbackContext>,
  runDb: RunDb,
) => {
  const { genericOAuth } = await import('better-auth/plugins/generic-oauth');

  return betterAuth({
    ...baseAuthOptions(input, {
      cookies: {
        state: { attributes: { sameSite: 'lax' } },
        oauth_state: { attributes: { sameSite: 'lax' } },
      },
    }),
    trustedOrigins: [...new Set([input.origin, publicOrigin])],
    database: serializedDrizzleAdapter(input.store, runDb),
    account: {
      accountLinking: {
        enabled: true,
        disableImplicitLinking: true,
        allowDifferentEmails: true,
        trustedProviders: [OIDC_PROVIDER_ID],
      },
    },
    plugins: [genericOAuth({ config: [providerConfig(config, publicOrigin, context)] })],
    hooks: {
      before: createAuthMiddleware(async () => {
        const start = context.getStore()?.start;

        if (start) await addOAuthServerContext(start);
      }),
      after: applyRememberMeHook(async () => {
        const state = context.getStore();
        const flow = await readFlow();

        if (state?.start || !state || !flow) return undefined;

        state.flow = flow;

        return !flow.isLink && !flow.mobileCodeChallenge ? flow.rememberMe : undefined;
      }),
    },
    databaseHooks: oidcDatabaseHooks(input, config, context, runDb),
  });
};

const finalizeMobileCallback = async (
  input: OidcEngineInput,
  state: OidcCallbackContext,
  mobileCodeChallenge: string,
  mobileCallbackTarget: string | undefined,
  response: Response,
  runDb: RunDb,
) => {
  const { createdSessionId } = state;

  if (createdSessionId) {
    // Discard the browser session created during callback; the phone mints its own via /mobile/redeem.
    const claim = await runDb(() => {
      const discarded = input.store.db
        .delete(sessionTable)
        .where(eq(sessionTable.id, createdSessionId))
        .returning({ id: sessionTable.id })
        .all();

      const current = input.oidcStore.status();

      return discarded.length > 0 && current.enabled && current.linked
        ? input.issueMobileClaim(mobileCodeChallenge)
        : null;
    });

    return mobileCallback(
      claim ? { claim } : { error: MOBILE_SIGN_IN_ERROR_CODES.unauthorized },
      mobileCallbackTarget,
    );
  }

  const location = response.headers.get('location') ?? '';

  const error =
    location && URL.canParse(location) ? new URL(location).searchParams.get('error') : null;

  return mobileCallback(
    { error: error || MOBILE_SIGN_IN_ERROR_CODES.unauthorized },
    mobileCallbackTarget,
  );
};

const keepSignedInSession = (input: OidcEngineInput, sessionId: string) => {
  const current = input.oidcStore.status();

  const alive = input.store.db
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(eq(sessionTable.id, sessionId))
    .get();

  if (alive && current.enabled && current.linked) return true;

  input.store.db.delete(sessionTable).where(eq(sessionTable.id, sessionId)).run();

  return false;
};

const finalizeCallbackResponse = async (
  input: OidcEngineInput,
  state: OidcCallbackContext,
  answered: Response,
  publicOrigin: string,
  runDb: RunDb,
) => {
  // A refusal with no redirect would leave the browser on a blank page.
  const response =
    answered.status < 400
      ? answered
      : redirectResponse(
          oidcReturnUrl(publicOrigin, state.flow?.isLink ? 'link' : 'signIn', 'error'),
        );

  if (state.flow?.isLink) {
    const location = URL.parse(response.headers.get('location') ?? '', publicOrigin);
    const returned = location?.searchParams.get(OIDC_RETURN_PARAM);

    if (response.status >= 300 && response.status < 400 && returned === 'linked') {
      await runDb(() => {
        if (input.oidcStore.isLinked()) input.oidcStore.recordLinked(state.capturedEmail ?? null);
      });
    }

    return response;
  }

  if (state.flow?.mobileCodeChallenge) {
    return finalizeMobileCallback(
      input,
      state,
      state.flow.mobileCodeChallenge,
      state.flow.mobileCallback,
      response,
      runDb,
    );
  }

  const { createdSessionId } = state;

  if (!createdSessionId) return response;

  return (await runDb(() => keepSignedInSession(input, createdSessionId)))
    ? response
    : redirectResponse(oidcReturnUrl(publicOrigin, 'signIn', 'error'));
};

type BuiltOidcEngine = Awaited<ReturnType<typeof buildOidcAuth>>;

// Better Auth fetches discovery on init and retries on the next request if the IdP was unreachable,
// so caching one engine per saved config revision and origin is safe.
const createOidcEngineLoader = (
  input: OidcEngineInput,
  context: AsyncLocalStorage<OidcCallbackContext>,
  runDb: RunDb,
) => {
  let cached: { revision: number; origin: string; engine: Promise<BuiltOidcEngine> } | undefined;

  return async (publicOrigin = input.origin) => {
    const snapshot = await runDb(() => ({
      config: input.oidcStore.read(),
      revision: input.oidcStore.revision(),
    }));

    if (!snapshot.config) return null;

    if (
      oidcPreset(snapshot.config.preset).protocol === 'oidc' &&
      !isIssuerUrlAllowed(snapshot.config.issuerUrl)
    ) {
      return null;
    }

    if (cached?.revision !== snapshot.revision || cached.origin !== publicOrigin) {
      const entry = {
        revision: snapshot.revision,
        origin: publicOrigin,
        engine: buildOidcAuth(input, snapshot.config, publicOrigin, context, runDb).catch(
          (error: unknown) => {
            if (cached === entry) cached = undefined;

            throw error;
          },
        ),
      };

      cached = entry;
    }

    return cached.engine;
  };
};

const runOidcCallback = async (
  input: OidcEngineInput,
  engine: BuiltOidcEngine,
  request: Request,
  publicOrigin: string,
  context: AsyncLocalStorage<OidcCallbackContext>,
  runDb: RunDb,
) => {
  const url = new URL(request.url);
  const state: OidcCallbackContext = {};

  const internalUrl = new URL(`/api/auth/callback/${OIDC_PROVIDER_ID}${url.search}`, input.origin);

  const rewritten = new Request(internalUrl.toString(), {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
  });

  const response = await context.run(state, () => engine.handler(rewritten));

  return finalizeCallbackResponse(input, state, response, publicOrigin, runDb);
};

type OidcLinkOptions = {
  callbackURL: string;
  errorCallbackURL: string;
};

type OidcSignInOptions = OidcLinkOptions & OidcStart;

const startOidcLink = (engine: BuiltOidcEngine, headers: Headers, options: OidcLinkOptions) =>
  engine.api.linkSocialAccount({
    headers,
    body: {
      provider: OIDC_PROVIDER_ID,
      callbackURL: options.callbackURL,
      errorCallbackURL: options.errorCallbackURL,
      disableRedirect: true,
    },
    asResponse: true,
  });

const startOidcSignIn = (
  engine: BuiltOidcEngine,
  context: AsyncLocalStorage<OidcCallbackContext>,
  headers: Headers,
  { callbackURL, errorCallbackURL, ...start }: OidcSignInOptions,
) =>
  context.run({ start }, () =>
    engine.api.signInSocial({
      headers,
      body: { provider: OIDC_PROVIDER_ID, callbackURL, errorCallbackURL, disableRedirect: true },
      asResponse: true,
    }),
  );

export const createOidcEngine = (input: OidcEngineInput) => {
  const context = new AsyncLocalStorage<OidcCallbackContext>();
  const inAccess = new AsyncLocalStorage<boolean>();

  const runDb: RunDb = (work) =>
    inAccess.getStore()
      ? Promise.resolve().then(work)
      : input.store.access.run(() => inAccess.run(true, work));

  const getEngine = createOidcEngineLoader(input, context, runDb);

  return {
    startLink: async (headers: Headers, options: OidcLinkOptions, publicOrigin = input.origin) => {
      const engine = await getEngine(publicOrigin);

      return engine ? startOidcLink(engine, headers, options) : null;
    },
    startSignIn: async (
      headers: Headers,
      options: OidcSignInOptions,
      publicOrigin = input.origin,
    ) => {
      const engine = await getEngine(publicOrigin);

      return engine ? startOidcSignIn(engine, context, headers, options) : null;
    },
    handleCallback: async (request: Request, publicOrigin = input.origin) => {
      const engine = await getEngine(publicOrigin);

      return engine ? runOidcCallback(input, engine, request, publicOrigin, context, runDb) : null;
    },
  };
};

export type OidcEngine = ReturnType<typeof createOidcEngine>;
