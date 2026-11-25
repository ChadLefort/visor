import { isRecord } from '@visor/shared/json-shape';
import type { AntigravityConnectionOptions } from 'pi-antigravity-acp-provider/src/acp/connection.ts';

export type PermissionRequest = Parameters<
  NonNullable<NonNullable<AntigravityConnectionOptions['handlers']>['onPermission']>
>[0];

// The package's server that offers Visor's tools to Antigravity, and the names it gives them.
const BRIDGE = 'pi-bridge';
const BRIDGED_CALL = /^Run mcp_pi-bridge_pi_\w+\??$/;
// Antigravity runs some calls through call_mcp_tool, whose input names the server and the tool.
const PROXIED_CALL = /^MCP Tool (pi_\w+)\??$/;

const isVisorTool = ({ title, rawInput }: PermissionRequest['toolCall']) => {
  const input = isRecord(rawInput) ? rawInput : {};
  const proxied = PROXIED_CALL.exec(title?.trim() ?? '')?.[1];

  if (proxied) return input.ServerName === BRIDGE && input.ToolName === proxied;

  return typeof input.CommandLine !== 'string' && BRIDGED_CALL.test(title?.trim() ?? '');
};

const choose = (options: PermissionRequest['options'], kinds: string[]) =>
  kinds.map((kind) => options.find((option) => option.kind === kind)).find(Boolean);

// Antigravity asks before it calls any tool. Visor's own tools go ahead: Visor runs them with its
// approvals and guards. Antigravity's built-in tools are refused here, rather than handed to the
// conversation as a call to a tool Visor doesn't have, which shows as a failure.
export const answerPermission = async ({ toolCall, options }: PermissionRequest) => {
  const option = isVisorTool(toolCall)
    ? choose(options, ['allow_once', 'allow_always'])
    : choose(options, ['reject_once', 'reject_always']);

  return option
    ? { outcome: { outcome: 'selected' as const, optionId: option.optionId } }
    : { outcome: { outcome: 'cancelled' as const } };
};
