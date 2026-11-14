// Deploys from the GitHub view, when the app's visor offers them. `visor deploy-json` owns the
// targets: the apps, environments and plan rules. The app shows them, asks before dispatching and
// follows the runs it starts.
import * as z from 'zod/mini';

export const DEPLOY_LIMITS = { groups: 10, apps: 20, envs: 10, tag: 255 } as const;

// Names as visor spells them; visor itself decides which apps, environments and tags exist.
const NAME = /^[a-z][a-z0-9-]{0,40}$/;

const names = (limit: number, what: string) => {
  const error = `Choose at least one ${what}.`;

  return z
    .array(z.string({ error }).check(z.regex(NAME, { error })), { error })
    .check(z.minLength(1, { error }), z.maxLength(limit, { error }));
};

const groupError = 'Choose a tag for each group.';
const groupsError = 'Choose a tag and the apps it deploys.';

export const DeployGroupSchema = z.object(
  {
    tag: z
      .string({ error: groupError })
      .check(
        z.maxLength(DEPLOY_LIMITS.tag, { error: groupError }),
        z.trim(),
        z.minLength(1, { error: groupError }),
      ),
    apps: names(DEPLOY_LIMITS.apps, 'app'),
  },
  { error: groupError },
);

/** Which apps go out from which tags, and to which environments. */
export const DeploySelectionSchema = z.object({
  groups: z
    .array(DeployGroupSchema, { error: groupsError })
    .check(
      z.minLength(1, { error: groupsError }),
      z.maxLength(DEPLOY_LIMITS.groups, { error: groupsError }),
    ),
  envs: names(DEPLOY_LIMITS.envs, 'environment'),
});

export type DeploySelection = z.infer<typeof DeploySelectionSchema>;

const REQUEST = { version: z.literal(1) };

/** What the app asks `visor deploy-json`; dispatching starts real workflows, so it says so. */
export const DeployJsonRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...REQUEST, action: z.literal('options') }),
  z.strictObject({ ...REQUEST, action: z.literal('runs') }),
  z.strictObject({ ...REQUEST, action: z.literal('plan'), ...DeploySelectionSchema.shape }),
  z.strictObject({
    ...REQUEST,
    action: z.literal('dispatch'),
    ...DeploySelectionSchema.shape,
    confirm: z.literal(true),
  }),
]);

export type DeployJsonRequest = z.infer<typeof DeployJsonRequestSchema>;

/** What an app is, which the app shows as its icon: a database, an API or a client. */
const DeployAppKindSchema = z.enum(['database', 'api', 'client']);

export type DeployAppKind = z.infer<typeof DeployAppKindSchema>;

export const DeployOptionsSchema = z.object({
  repo: z.string(),
  apps: z.array(z.string()),
  /** In the order to show them, the most important first. */
  envs: z.array(z.string()),
  tags: z.array(z.string()),
  /** The environments that are production, which the app marks. */
  production: z._default(z.array(z.string()), []),
  /** What each app is, where visor says; an app it leaves out shows no icon. */
  kinds: z._default(z.record(z.string(), DeployAppKindSchema), {}),
});

export type DeployOptions = z.infer<typeof DeployOptionsSchema>;

const DISPATCH_FIELDS = {
  tag: z.string(),
  env: z.string(),
  apps: z.array(z.string()),
  workflow: z.string(),
  command: z.string(),
};

/** One `gh workflow run` the plan makes. */
export const DeployDispatchSchema = z.object(DISPATCH_FIELDS);

export type DeployDispatch = z.infer<typeof DeployDispatchSchema>;

export const DeployPlanSchema = z.object({
  dispatches: z.array(DeployDispatchSchema),
  production: z.boolean(),
  migrations: z.boolean(),
});

export type DeployPlan = z.infer<typeof DeployPlanSchema>;

const RESULT_FIELDS = {
  index: z.number(),
  dispatch: DeployDispatchSchema,
  status: z.enum(['dispatched', 'failed', 'dry-run']),
  runId: z.optional(z.number()),
  url: z.optional(z.string()),
  error: z.optional(z.string()),
};

export const DeployResultSchema = z.object(RESULT_FIELDS);

export type DeployResult = z.infer<typeof DeployResultSchema>;

const DONE_FIELDS = { dispatched: z.number(), failed: z.number(), stopped: z.boolean() };

export const DeployDoneSchema = z.object(DONE_FIELDS);

export type DeployDone = z.infer<typeof DeployDoneSchema>;

/** What a dispatch streams: each workflow as it starts, then a summary or why it couldn't. */
export const DeployEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('result'), ...RESULT_FIELDS }),
  z.object({ type: z.literal('done'), ...DONE_FIELDS }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);

export type DeployEvent = z.infer<typeof DeployEventSchema>;

/** A deploy visor started and remembers, newest first. */
export const DeployRunSchema = z.object({
  ...DISPATCH_FIELDS,
  runId: z.number(),
  url: z.optional(z.string()),
});

export type DeployRun = z.infer<typeof DeployRunSchema>;

// visor's complete JSON output, including the non-streaming options, plan and history replies.
export const DeployJsonEventSchema = z.discriminatedUnion('type', [
  z.extend(DeployOptionsSchema, { type: z.literal('options') }),
  z.extend(DeployPlanSchema, { type: z.literal('plan') }),
  z.object({ type: z.literal('result'), ...RESULT_FIELDS }),
  z.object({ type: z.literal('done'), ...DONE_FIELDS }),
  z.object({ type: z.literal('runs'), runs: z.array(DeployRunSchema) }),
  z.object({
    type: z.literal('error'),
    code: z.enum(['INVALID_REQUEST', 'INVALID_PLAN', 'UNAVAILABLE']),
    message: z.string(),
  }),
]);

export type DeployJsonEvent = z.infer<typeof DeployJsonEventSchema>;
