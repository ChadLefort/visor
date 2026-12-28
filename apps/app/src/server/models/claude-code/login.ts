// oxlint-disable-next-line visor/comments -- pi-claude-code reports a check that didn't work as no login
/** Whether Claude Code couldn't say if it's signed in, which its provider reports as signed out. */
export const claudeCheckFailed = async () => {
  const [{ claudeLogin }, { claudeCodeEnv }] = await Promise.all([
    import('@earendil-works/pi-claude-code/src/claude-cli.ts'),
    import('@earendil-works/pi-claude-code/src/provider.ts'),
  ]);

  return (await claudeLogin(claudeCodeEnv())).diagnostic === true;
};
