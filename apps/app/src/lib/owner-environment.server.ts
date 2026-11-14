// What only the owner's shell sets: credentials and decryption keys (a dotenvx private key the
// visor wrapper exported among them), workplace, Git, Pi and model provider settings, Codex's
// folder, and every VISOR_ variable, his own visor (VISOR_CLI_PATH, VISOR_CLI_ENTRY and
// VISOR_CLI_OUT) among them.
const OWNER_ONLY =
  /TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY|^JIRA_|^GH_|^GITHUB_|^GIT_|^PI_|^VISOR_|^ANTHROPIC|^OPENAI|^CODEX_/;

/**
 * Unsets in `env` what only the owner's shell sets, for a process that must never reach it: each
 * test process, through the preload, and the demo.
 */
export const forgetOwnerEnvironment = (env: NodeJS.ProcessEnv) => {
  for (const name of Object.keys(env)) if (OWNER_ONLY.test(name)) delete env[name];
};
