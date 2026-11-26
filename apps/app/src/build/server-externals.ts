import type { Plugin } from 'vite';

// These packages load workers, native libraries or other files beside their JavaScript.
export const RESOURCE_PACKAGES = [
  '@devcontainers/cli',
  '@earendil-works/chord',
  '@earendil-works/pi-ai',
  // Runs Claude Code with an MCP config it loads from beside its source.
  '@earendil-works/pi-claude-code',
  '@earendil-works/pi-codemode',
  '@earendil-works/pi-coding-agent',
  '@earendil-works/pi-durable',
  '@earendil-works/pi-mcp',
  '@ff-labs/fff-bun',
  'discord.js',
  'editorconfig',
  // Runs as its own process for the device panel, with native helpers beside its JavaScript.
  'expo-device-hub',
  // Starts Google's server through a supervisor script, and reads its signed release list, both
  // from beside its source.
  'pi-antigravity-acp-provider',
  'typescript',
] as const;

// Vite copies a package that ships TypeScript into the server build even when it's listed as
// external, so the files it loads from beside its source go missing and its own imports get
// bundled. Keep these packages external so Bun resolves them from node_modules at runtime.
export const externalizeServerPackages = (
  packages: readonly string[],
  name = 'visor-server-externals',
): Plugin => ({
  name,
  enforce: 'pre',
  apply: 'build',
  applyToEnvironment: (environment) => environment.config.consumer === 'server',
  resolveId: (id) =>
    packages.some((root) => id === root || id.startsWith(`${root}/`))
      ? { id, external: true }
      : undefined,
});
