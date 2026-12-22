import * as z from 'zod/mini';

/**
 * The capabilities contract this build reads, from `visor capabilities`. A new capability or field
 * is an addition to this version, which older readers ignore. Only a change an older reader would
 * misread bumps it.
 */
export const CLI_CAPABILITIES_VERSION = 1;

// oxlint-disable-next-line visor/comments -- a visor built outside this repository answers with these names too
/**
 * What a visor CLI can do for Visor. `workspaces` is the managed protocol, `deploy` answers
 * `deploy-json`, `environment-check` checks a repository's env files, `phone` serves a client to a
 * phone and `vm-copies` makes a VM with its own copy of a repository, saying how far it is.
 */
export const CLI_CAPABILITIES = [
  'workspaces',
  'deploy',
  'environment-check',
  'phone',
  'skills',
  'vm-copies',
] as const;

export type CliCapability = (typeof CLI_CAPABILITIES)[number];

const ID = z.string().check(z.maxLength(64), z.regex(/^[a-z][a-z0-9-]*$/));

const VERSION = z.int().check(z.positive());

const CliNameSchema = z
  .string()
  .check(z.maxLength(32), z.regex(/^[\p{L}\p{N}\p{P}\p{S}](?: ?[\p{L}\p{N}\p{P}\p{S}])*$/u));

/** Only the version, which every contract version keeps, so a newer reply of any shape is known. */
const VersionedSchema = z.looseObject({ version: VERSION });

export const CliCapabilitiesSchema = z.object({
  version: VERSION,
  /**
   * Which visor answered, by its id, and its package version, with the name it goes by when it
   * gives one. A name that isn't one is dropped rather than losing the rest of the answer.
   */
  cli: z.object({
    id: ID,
    version: z.string().check(z.maxLength(64)),
    name: z.catch(z.optional(CliNameSchema), undefined),
  }),
  /** Capability ids; ones this build doesn't know are a newer CLI's, which it only lists. */
  capabilities: z.array(z.string().check(z.maxLength(64))).check(z.maxLength(64)),
});

export type CliCapabilitiesReply = z.infer<typeof CliCapabilitiesSchema>;

export type CliCapabilities =
  | {
      status: 'ready';
      cli: CliCapabilitiesReply['cli'];
      capabilities: CliCapability[];
      others: string[];
    }
  | { status: 'unsupported'; version: number }
  /** No CLI, or one from before the probe, which offers nothing beyond what every visor did. */
  | { status: 'missing' };

const isCapability = (id: string): id is CliCapability =>
  (CLI_CAPABILITIES as readonly string[]).includes(id);

export const readCliCapabilities = (value: unknown): CliCapabilities => {
  const versioned = VersionedSchema.safeParse(value);

  if (!versioned.success) return { status: 'missing' };

  const { version } = versioned.data;

  if (version !== CLI_CAPABILITIES_VERSION) return { status: 'unsupported', version };

  const parsed = CliCapabilitiesSchema.safeParse(value);

  if (!parsed.success) return { status: 'missing' };

  const { cli, capabilities } = parsed.data;
  const ids = [...new Set(capabilities)];

  return {
    status: 'ready',
    cli,
    capabilities: ids.filter(isCapability),
    others: ids.filter((id) => !isCapability(id) && z.safeParse(ID, id).success),
  };
};

export const offers = (capabilities: CliCapabilities, capability: CliCapability) =>
  capabilities.status === 'ready' && capabilities.capabilities.includes(capability);
