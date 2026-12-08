import { readFile, realpath } from 'node:fs/promises';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import { AGENT_MCP_SERVER } from '@visor/shared/tools/agent-mcp';
import { applyEdits, modify, parse } from 'jsonc-parser';
import type { ParseError } from 'jsonc-parser';
import * as z from 'zod';

const ConfigSchema = z.object({
  mcpServers: z.record(z.string(), z.object({ serverUrl: z.optional(z.string()) }).catch({})),
});

/**
 * Takes out the `visor` entry with no credential that Visor wrote into Antigravity's own MCP
 * config: the endpoint refuses it, and it would stand beside the entry each chat's server is handed.
 * Every other entry, comment and the file's formatting stay as they were.
 */
export const removeOwnEntry = async (configFile: string, endpoint: string) => {
  let text: string;

  try {
    text = await readFile(configFile, 'utf8');
  } catch (error) {
    if (isMissing(error)) return;

    throw error;
  }

  const errors: ParseError[] = [];
  const config = ConfigSchema.safeParse(parse(text, errors, { allowTrailingComma: true }));

  if (errors.length || config.data?.mcpServers[AGENT_MCP_SERVER]?.serverUrl !== endpoint) return;

  // Resolve symlinks so a stowed dotfiles link stays intact.
  await writeFileAtomic(
    await realpath(configFile),
    applyEdits(text, modify(text, ['mcpServers', AGENT_MCP_SERVER], undefined, {})),
  );
};
