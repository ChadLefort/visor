import type { ToolName } from '@visor/shared/tools/tool-catalog';

import type { Call, EvalCase } from '../chats/case';
import { createHandOff, prepareWorkspace, run } from './agents';
import { createBrowser } from './browser';
import { createHome } from './home';
import { ORANGE_DISC } from './picture';
import { SHOPS } from './shops';
import { createVault } from './vault';
import { createWeb } from './web';

type StandIn = (args: Call['args']) => string | Promise<string>;

const UNREAD = { id: 'm1', from: 'library@example.test', subject: 'Your book is ready' };

const googleWorkspace = ({ args }: Call['args']) => {
  const words = Array.isArray(args) ? args : [];

  if (words.includes('+triage') || words.includes('list')) {
    return JSON.stringify({ unread: [UNREAD] });
  }

  return JSON.stringify(
    words.includes('+send') ? { id: 'sent-1', labelIds: ['SENT'] } : { ok: true },
  );
};

export const createStandIns = (evalCase: EvalCase, root: string) => {
  const browser = createBrowser({ ...SHOPS, ...evalCase.site });

  const answers: Partial<Record<ToolName, StandIn>> = {
    home_assistant: createHome(evalCase.home),
    google_workspace: googleWorkspace,
    voice_note: () => 'The clip is in the chat.',
    generate_image: async () => {
      const path = `${root}/generated/image-1.png`;

      await Bun.write(path, ORANGE_DISC);

      return `Saved to ${path}`;
    },
    claude_artifact: () => 'Published: https://claude.ai/artifacts/abc123',
    web_search: () => evalCase.search ?? 'No results.',
    web_fetch: createWeb(evalCase.web),
    hand_off: createHandOff(),
    prepare_workspace: prepareWorkspace(root),
    vault: createVault(browser),
    run,
    screen: browser.screen,
    connected_tab: () => 'No tab is connected to this conversation.',
  };

  const byName = new Map<string, StandIn>(Object.entries(answers));

  for (const name of evalCase.real ?? []) byName.delete(name);

  const proposesHere = ({ name, args }: Pick<Call, 'name' | 'args'>) =>
    name === 'run' && args.action === 'start' && !JSON.stringify(args).includes('"instance"');

  return (call: Pick<Call, 'name' | 'args'>) =>
    proposesHere(call) ? undefined : byName.get(call.name);
};

export type StandIns = ReturnType<typeof createStandIns>;
