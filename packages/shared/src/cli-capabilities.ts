import * as z from 'zod/mini';

/**
 * The capabilities contract this build reads, from `visor capabilities`. A new capability or field
 * is an addition to this version, which older readers ignore. Only a change an older reader would
 * misread bumps it.
 */
export const CLI_CAPABILITIES_VERSION = 1;

/**
 * What a visor CLI can do for Visor. `workspaces` is the managed protocol, `deploy` answers
 * `deploy-json`, `environment-check` checks a repository's env files and `phone` serves a client
 * to a phone. `mcp-bridge` relays an agent's MCP calls to Visor's own tools.
 */
export const CLI_CAPABILITIES = [
  'workspaces',
  'deploy',
  'environment-check',
  'phone',
  'mcp-bridge',
] as const;

export type CliCapability = (typeof CLI_CAPABILITIES)[number];

const ID = z.string().check(z.maxLength(64), z.regex(/^[a-z][a-z0-9-]*$/));

const VERSION = z.int().check(z.positive());

/**
 * What a CLI calls itself in the app, like "Visor". Shown as plain text: one short line of letters,
 * numbers, punctuation and single spaces, with no control or formatting characters.
 */
const CliNameSchema = z
  .string()
  .check(z.maxLength(32), z.regex(/^[\p{L}\p{N}\p{P}\p{S}](?: ?[\p{L}\p{N}\p{P}\p{S}])*$/u));

/** Only the version, which every contract version keeps, so a newer reply of any shape is known. */
const VersionedSchema = z.looseObject({ version: VERSION });

/** What `visor capabilities` writes, as one JSON line. */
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

/** What Visor knows about its CLI: what it offers, or why it can't tell. */
export type CliCapabilities =
  | {
      status: 'ready';
      cli: CliCapabilitiesReply['cli'];
      capabilities: CliCapability[];
      /** Ids this build doesn't know, from a newer CLI, which Settings lists as they are. */
      others: string[];
    }
  /** The CLI speaks a contract version this build doesn't read. */
  | { status: 'unsupported'; version: number }
  /** No CLI, or one from before the probe, which offers nothing beyond what every visor did. */
  | { status: 'missing' };

const isCapability = (id: string): id is CliCapability =>
  (CLI_CAPABILITIES as readonly string[]).includes(id);

/** Reads a probe's answer; anything that isn't one reads as an older CLI with no probe. */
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

/** Whether the CLI offers `capability`; an unknown or unsupported CLI offers nothing. */
export const offers = (capabilities: CliCapabilities, capability: CliCapability) =>
  capabilities.status === 'ready' && capabilities.capabilities.includes(capability);
