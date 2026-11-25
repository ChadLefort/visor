import { isRecord } from '@visor/shared/json-shape';
import type { AntigravityConnectionOptions } from 'pi-antigravity-acp-provider/src/acp/connection.ts';

export type PermissionRequest = Parameters<
  NonNullable<NonNullable<AntigravityConnectionOptions['handlers']>['onPermission']>
>[0];

const BRIDGE = 'pi-bridge';

// agy 1.5.2 marks an MCP call's permission request with
// _meta: { mcp: { server: 'pi-bridge', tool: 'pi_ping' }, is_mcp_tool_call: true }.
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

// Antigravity asks before every tool call. Visor's tools go ahead; Antigravity's own are refused.
export const answerPermission = async ({ toolCall, options }: PermissionRequest) => {
  const option = isVisorTool(toolCall)
    ? choose(options, ['allow_once'])
    : choose(options, ['reject_once', 'reject_always']);

  return option
    ? { outcome: { outcome: 'selected' as const, optionId: option.optionId } }
    : { outcome: { outcome: 'cancelled' as const } };
};
