import { isRecord } from '@visor/shared/json-shape';
import type { AntigravityConnectionOptions } from 'pi-antigravity-acp-provider/src/acp/connection.ts';

export type PermissionRequest = Parameters<
  NonNullable<NonNullable<AntigravityConnectionOptions['handlers']>['onPermission']>
>[0];

// The package's server that offers Visor's tools to Antigravity. Its tools are named pi_<tool>.
const BRIDGE = 'pi-bridge';

// Antigravity's server marks a call to an MCP tool in the request's _meta, with the server and tool,
// as in { mcp: { server: 'pi-bridge', tool: 'pi_ping' }, is_mcp_tool_call: true } (agy 1.5.2).
const isVisorTool = ({ _meta: meta }: PermissionRequest['toolCall']) => {
  const mcp = isRecord(meta) && meta.is_mcp_tool_call === true ? meta.mcp : undefined;

  return (
    isRecord(mcp) &&
    mcp.server === BRIDGE &&
    typeof mcp.tool === 'string' &&
    mcp.tool.startsWith('pi_')
  );
};

const choose = (options: PermissionRequest['options'], kinds: string[]) =>
  kinds.map((kind) => options.find((option) => option.kind === kind)).find(Boolean);

// Antigravity asks before it calls any tool. Visor's own tools go ahead: Visor runs them with its
// approvals and guards. Antigravity's built-in tools are refused here, rather than handed to the
// conversation as a call to a tool Visor doesn't have, which shows as a failure.
export const answerPermission = async ({ toolCall, options }: PermissionRequest) => {
  const option = isVisorTool(toolCall)
    ? choose(options, ['allow_once'])
    : choose(options, ['reject_once', 'reject_always']);

  return option
    ? { outcome: { outcome: 'selected' as const, optionId: option.optionId } }
    : { outcome: { outcome: 'cancelled' as const } };
};
